// C4 Ticket verification, the business rules (US5):
//   S5.1  upload a PDF for an approved leg -> read it on the job queue -> rep confirms anything missing
//   S5.2  cross-check every parsed ticket against the approved itinerary and the minimum connection time;
//         any mismatch flags it red, and the committee verifies or flags it by hand
// Every read is scoped to the caller's groups (404 outside scope). If the queue is down, jobs run inline.
import { pool, withTransaction } from '../../shared/db.js';
import { HttpError } from '../../shared/http.js';
import { enqueue, jobsOf, QUEUES } from '../../shared/jobs.js';
import { canAccessGroup, visibleGroupIds } from '../../shared/access.js';
import { deleteObject, getObject, newKey, putObject, signedUrl } from '../../shared/storage.js';
import { notifyGroupReps } from '../notifications/notification.service.js';
import { parseTicketPdf } from './ticket.parser.js';
import * as repo from './ticket.repository.js';
import { evaluateTicket, neighbourLegIds } from './ticket.validation.js';

// Minimum minutes between connecting trains, set by the committee (settings table); 30 if not set.
async function getMinTransitMinutes(db) {
  const { rows } = await db.query("SELECT value FROM settings WHERE key = 'min_transit_minutes'");
  let v = rows[0]?.value;
  if (typeof v === 'string') v = v.replace(/"/g, '');
  if (v && typeof v === 'object') v = v.value ?? v.minutes;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 30;
}

// A flagged ticket sends the group's rep an in-app notice (the bell), in the same transaction.
async function notifyTicketFlagged(db, ticket, redChecks) {
  const what = redChecks.map((c) => (c.rule_code === 'MANUAL_FLAG' ? `committee note: ${c.found}` : c.field)).join(', ');
  await notifyGroupReps(db, ticket.group_id, {
    kind: 'ticket_flagged', subjectType: 'ticket', subjectId: ticket.id,
    body: `A ticket needs a change (${what}). Open Tickets to see what does not match.`,
  });
}

export const MAX_TICKET_BYTES = 10 * 1024 * 1024; // A3 5.1: PDF, up to 10 MB
const INLINE_TIMEOUT_MS = 25_000; // inline fallback must still return inside the 30 s budget

const notFound = () => new HttpError(404, 'NOT_FOUND', 'Ticket not found');

// ---------- DTOs (file_key never leaves the server) ----------
export const toTicketDto = (t) => ({
  id: t.id,
  itinerary_id: t.itinerary_id,
  leg_id: t.leg_id,
  parse_status: t.parse_status,
  review_status: t.review_status,
  parsed: t.parsed_json ?? {},
  uploaded_by: t.uploaded_by,
  created_at: t.created_at,
  reviewed_by: t.reviewed_by,
  reviewed_at: t.reviewed_at,
  review_note: t.review_note,
});

const toCheckDto = (c) => ({
  id: c.id,
  rule_code: c.rule_code,
  field: c.field,
  expected: c.expected,
  found: c.found,
  flag_level: c.flag_level,
  checked_at: c.checked_at,
});

async function loadScoped(db, user, ticketId, { lock = false } = {}) {
  const ticket = await (lock ? repo.lockTicket(db, ticketId) : repo.getTicket(db, ticketId));
  if (!ticket || !(await canAccessGroup(db, user, ticket.group_id))) throw notFound();
  return ticket;
}

// ---------- S5.1: upload ----------
export async function uploadTicket({ user, itineraryId, legId, file }) {
  const itinerary = await repo.getItinerary(pool, itineraryId);
  if (!itinerary || !(await canAccessGroup(pool, user, itinerary.group_id))) {
    throw new HttpError(404, 'NOT_FOUND', 'Itinerary not found');
  }
  if (itinerary.status !== 'Approved') {
    throw new HttpError(409, 'ITINERARY_NOT_APPROVED', 'Upload tickets after your itinerary is approved.');
  }
  if (!file) throw new HttpError(422, 'VALIDATION', 'Attach a PDF ticket.', { file: 'Required' });
  if (file.size > MAX_TICKET_BYTES) throw new HttpError(413, 'FILE_TOO_LARGE', 'Tickets can be up to 10 MB.');
  // type is checked by content, not by file name (A3 5.1)
  if (file.mimetype !== 'application/pdf' || file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new HttpError(415, 'UNSUPPORTED_TYPE', 'Upload the ticket as a PDF.');
  }

  let legIdNum = null;
  if (legId !== undefined && legId !== null && legId !== '') {
    legIdNum = Number(legId);
    const legs = await repo.getLegs(pool, itineraryId);
    if (!Number.isInteger(legIdNum) || !legs.some((l) => l.id === legIdNum)) {
      throw new HttpError(422, 'VALIDATION', 'That leg is not part of this itinerary.', { leg_id: 'Unknown leg' });
    }
  }

  // "Replace ticket": a new upload for the same leg replaces the old one, unless it is already verified
  const previous = legIdNum ? await repo.findByLeg(pool, legIdNum) : null;
  if (previous?.review_status === 'verified') {
    throw new HttpError(409, 'TICKET_VERIFIED', 'This ticket was already verified by the committee.');
  }

  const fileKey = newKey('tickets', 'pdf');
  await putObject(fileKey, file.buffer, 'application/pdf');

  let ticket;
  try {
    ticket = await withTransaction(async (client) => {
      if (previous) await repo.deleteTicket(client, previous.id);
      return repo.insertTicket(client, { itineraryId, legId: legIdNum, fileKey, uploadedBy: user.id });
    });
  } catch (err) {
    await deleteObject(fileKey).catch(() => {});
    if (err.code === '23505') {
      throw new HttpError(409, 'TICKET_EXISTS', 'A ticket for this leg was just uploaded. Refresh and try again.');
    }
    throw err;
  }
  if (previous) deleteObject(previous.file_key).catch(() => {});

  await dispatchParse(ticket.id);
  return toTicketDto(await repo.getTicket(pool, ticket.id));
}

async function dispatchParse(ticketId) {
  const jobId = await enqueue(
    QUEUES.ticketParse,
    { ticketId },
    { retryLimit: 3, retryDelay: 5, retryBackoff: true, expireInSeconds: 120 },
  );
  if (jobId) return;
  // worker / queue not up yet: run inline, but never hold the request past the 30 s budget
  await Promise.race([
    processTicket(ticketId).catch((err) => console.error('[tickets] inline parse failed:', err)),
    new Promise((resolve) => setTimeout(resolve, INLINE_TIMEOUT_MS)),
  ]);
}

/** Worker entry point (also used inline). Safe to run twice: it only acts on tickets still 'queued'. */
export async function processTicket(ticketId) {
  const ticket = await repo.getTicket(pool, ticketId);
  if (!ticket || ticket.parse_status !== 'queued') return;

  const buffer = await getObject(ticket.file_key); // storage errors throw -> pg-boss retries with back-off
  const parsed = await parseTicketPdf(buffer); // bad PDFs do not throw; they come back as "missing"

  await withTransaction(async (client) => {
    const locked = await repo.lockTicket(client, ticketId);
    if (!locked || locked.parse_status !== 'queued') return;
    const json = { ...parsed.fields, missing: parsed.missing, source: 'parser', ...(parsed.error && { error: parsed.error }) };
    if (parsed.missing.length > 0) {
      await repo.updateParsed(client, ticketId, { parsedJson: json, parseStatus: 'needs_confirmation' });
      return;
    }
    await repo.updateParsed(client, ticketId, { parsedJson: json, parseStatus: 'parsed' });
    await runChecks(client, ticketId);
  });
}

// ---------- S5.1: Rep confirms or edits fields ----------
function validateFields(body = {}) {
  const errors = {};
  const out = {};
  out.train_no = String(body.train_no ?? '').trim();
  if (!/^[A-Za-z0-9]{3,10}$/.test(out.train_no)) errors.train_no = 'Enter the train number, for example 12991.';
  out.date = String(body.date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date) || Number.isNaN(new Date(`${out.date}T00:00:00Z`).getTime())) {
    errors.date = 'Enter a valid date.';
  }
  out.time = String(body.time ?? '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(out.time)) errors.time = 'Enter the departure time.';
  for (const key of ['from_station', 'to_station']) {
    out[key] = String(body[key] ?? '').trim();
    if (out[key].length < 2 || out[key].length > 80) errors[key] = 'Enter the station name.';
  }
  if (Object.keys(errors).length) throw new HttpError(422, 'VALIDATION', 'Check the highlighted fields.', errors);
  return out;
}

export async function patchFields({ user, ticketId, body }) {
  const fields = validateFields(body);
  return withTransaction(async (client) => {
    const ticket = await loadScoped(client, user, ticketId, { lock: true });
    if (ticket.parse_status !== 'needs_confirmation') {
      throw new HttpError(409, 'NOT_AWAITING_CONFIRMATION', 'This ticket does not need confirming.');
    }
    await repo.updateParsed(client, ticket.id, { parsedJson: { ...fields, missing: [], source: 'rep' }, parseStatus: 'parsed' });
    await runChecks(client, ticket.id); // re-runs the cross-check
    return toTicketDto(await repo.getTicket(client, ticket.id));
  });
}

// ---------- S5.2: cross-check ----------
async function runChecks(client, ticketId, { cascade = true } = {}) {
  const ticket = await repo.getTicket(client, ticketId);
  if (!ticket || ticket.parse_status !== 'parsed') return;

  // One transaction client runs one query at a time, so these are awaited in turn.
  const legs = await repo.getLegs(client, ticket.itinerary_id);
  const minTransit = await getMinTransitMinutes(client);
  const siblings = await repo.listByItinerary(client, ticket.itinerary_id);
  const siblingFields = new Map(
    siblings.filter((s) => s.id !== ticket.id && s.parse_status === 'parsed' && s.leg_id).map((s) => [s.leg_id, s.parsed_json]),
  );

  const result = evaluateTicket({ fields: ticket.parsed_json, legId: ticket.leg_id, legs, minTransitMinutes: minTransit, siblingFields });

  if (!ticket.leg_id && result.leg && !(await repo.findByLeg(client, result.leg.id))) {
    await repo.setLeg(client, ticket.id, result.leg.id);
  }
  await repo.replaceAutoChecks(client, ticket.id, result.checks);

  const redChecks = result.checks.filter((c) => c.flag_level === 'red');
  const anyRed = redChecks.length > 0 || (await repo.hasManualFlag(client, ticket.id));
  let next = ticket.review_status;
  if (anyRed) next = 'flagged';
  else if (next === 'flagged') next = 'unreviewed';
  if (next !== ticket.review_status) {
    await repo.setReviewStatus(client, ticket.id, next);
    if (next === 'flagged') await notifyTicketFlagged(client, ticket, redChecks);
  }

  if (cascade && result.leg) {
    // a changed time on this ticket can change the layover shown on the neighbouring legs' tickets
    const neighbours = neighbourLegIds(legs, result.leg.id);
    for (const s of siblings) {
      if (s.parse_status === 'parsed' && neighbours.includes(s.leg_id)) await runChecks(client, s.id, { cascade: false });
    }
  }
}

// ---------- reads ----------
export async function listForItinerary({ user, itineraryId }) {
  const itinerary = await repo.getItinerary(pool, itineraryId);
  if (!itinerary || !(await canAccessGroup(pool, user, itinerary.group_id))) {
    throw new HttpError(404, 'NOT_FOUND', 'Itinerary not found');
  }
  const tickets = await repo.listByItinerary(pool, itineraryId);
  const checks = await repo.listChecks(pool, tickets.map((t) => t.id));
  return tickets.map((t) => ({
    ticket: toTicketDto(t),
    checks: checks.filter((c) => c.ticket_id === t.id).map(toCheckDto),
  }));
}

export async function getChecks({ user, ticketId }) {
  await loadScoped(pool, user, ticketId);
  return (await repo.listChecks(pool, [ticketId])).map(toCheckDto);
}

export async function getFileUrl({ user, ticketId }) {
  const ticket = await loadScoped(pool, user, ticketId);
  return signedUrl(ticket.file_key, { ttlSeconds: 300 }); // 5-minute signed URL
}

/** MEN-08 table. An addition to A3 section 5.6: GET /tickets?flagged=true&group_id=&limit=&cursor= */
const toLegDto = (r) => (r.leg_id
  ? {
      id: r.leg_id,
      seq: r.leg_seq,
      mode: r.leg_mode,
      train_no: r.leg_train_no,
      from: r.leg_from_station || r.leg_from_city,
      to: r.leg_to_station || r.leg_to_city,
      depart_at: r.leg_depart_at,
    }
  : null);
const toGroupDto = (r) => ({ id: r.group_id, code: r.group_code, title: r.group_title });

export async function listForReview({ user, flaggedOnly, status, groupId, limit = 50, cursor }) {
  const groupIds = await visibleGroupIds(pool, user);
  if (groupId && groupIds && !groupIds.includes(Number(groupId))) return { items: [], next_cursor: null };
  if (status === 'not_submitted') {
    const legs = await repo.listMissingTickets(pool, { groupIds, groupId: groupId ? Number(groupId) : null });
    return { items: legs.map((r) => ({ ticket: null, group: toGroupDto(r), leg: toLegDto(r), red_count: 0 })), next_cursor: null };
  }
  const take = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const rows = await repo.listForReview(pool, {
    groupIds,
    groupId: groupId ? Number(groupId) : null,
    flaggedOnly,
    status,
    limit: take,
    cursor: cursor ? Number(cursor) : null,
  });
  const page = rows.slice(0, take);
  return {
    items: page.map((r) => ({
      ticket: toTicketDto(r),
      group: toGroupDto(r),
      leg: toLegDto(r),
      red_count: r.red_count,
    })),
    next_cursor: rows.length > take ? String(page[page.length - 1].id) : null,
  };
}

// ---------- verify / flag (committee and Head for their groups) ----------
export async function verifyTicket({ user, ticketId, note }) {
  const text = note == null ? null : String(note).trim();
  if (text && text.length > 500) throw new HttpError(422, 'VALIDATION', 'Keep the note under 500 characters.', { note: 'Too long' });
  return withTransaction(async (client) => {
    const ticket = await loadScoped(client, user, ticketId, { lock: true });
    if (ticket.parse_status !== 'parsed') {
      throw new HttpError(409, 'TICKET_NOT_PARSED', 'The Rep has not confirmed this ticket yet.');
    }
    await repo.deleteManualFlags(client, ticket.id);
    await repo.markReviewed(client, ticket.id, { status: 'verified', by: user.id, note: text || null });
    return toTicketDto(await repo.getTicket(client, ticket.id));
  });
}

export async function flagTicket({ user, ticketId, reason }) {
  const text = String(reason ?? '').trim();
  if (text.length < 3 || text.length > 500) {
    throw new HttpError(422, 'VALIDATION', 'Say why you are flagging this ticket (3 to 500 characters).', { reason: 'Required' });
  }
  return withTransaction(async (client) => {
    const ticket = await loadScoped(client, user, ticketId, { lock: true });
    await repo.deleteManualFlags(client, ticket.id);
    await repo.insertManualFlag(client, ticket.id, text);
    await repo.markReviewed(client, ticket.id, { status: 'flagged', by: user.id, note: text });
    await notifyTicketFlagged(client, ticket, [{ rule_code: 'MANUAL_FLAG', field: 'manual', found: text }]);
    return toTicketDto(await repo.getTicket(client, ticket.id));
  });
}

// Job queue handler: read and cross-check each uploaded ticket (registered by the API and the worker).
export async function registerTicketWorker(boss) {
  await boss.work(QUEUES.ticketParse, { pollingIntervalSeconds: 1 }, async (arg) => {
    for (const job of jobsOf(arg)) await processTicket(job.data.ticketId);
  });
}
