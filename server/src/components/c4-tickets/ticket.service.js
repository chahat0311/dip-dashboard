// FILE: c4-tickets/ticket.service.js  (feature: tickets - business logic)
// Called by: ticket.controller.js (HTTP) and ticket.worker.js (background parse job).
// Reads:  itineraries/legs (c2.adapter.js), tickets + ticket_checks (ticket.repository.js),
//         min transfer time (c4.deps.js -> settings table), group scope (services/scope.js).
// Writes: the PDF to storage (services/storage.js), ticket rows/checks, rep notifications (c4.deps.js).
// Life of a ticket:
//   rep uploads PDF -> parse_status 'queued' -> job "ticket-parse" -> ticket.parser.js reads the PDF
//   -> 'parsed' (all fields found) or 'needs_confirmation' (rep fills the gaps via PATCH /fields)
//   -> runChecks compares it with the itinerary leg (ticket.validation.js) -> review_status
//      'unreviewed' / 'flagged' -> committee verifies ('verified') or rejects ('flagged' + MANUAL_FLAG).

// C4 Ticket Verification: S5.1 (upload + parse) and S5.2 (cross-check + verify / flag).
// Rules from A3: uploads only for Approved itineraries; every read is scoped (404 outside scope);
// parse and cross-check run in the worker, with an inline fallback when the queue is unavailable.
import { pool, withTransaction } from '../../db/index.js';
import { HttpError } from '../../lib/httpError.js';
import { enqueue, QUEUES } from '../../jobs/boss.js';
import { canAccessGroup, visibleGroupIds } from '../../services/scope.js';
import { deleteObject, getObject, newKey, putObject, signedUrl } from '../../services/storage.js';
import * as c2 from './c2.adapter.js';
import { getMinTransitMinutes, notifyTicketFlagged, notifyTicketVerified } from './c4.deps.js';
import { parseTicketPdf } from './ticket.parser.js';
import * as repo from './ticket.repository.js';
import { evaluateTicket, neighbourLegIds, nextReviewStatus } from './ticket.validation.js';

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

// Load a ticket and make sure the user may see its group; otherwise behave as if it does not exist (404).
async function loadScoped(db, user, ticketId, { lock = false } = {}) {
  const ticket = await (lock ? repo.lockTicket(db, ticketId) : repo.getTicket(db, ticketId));
  if (!ticket || !(await canAccessGroup(user, ticket.group_id, db))) throw notFound();
  return ticket;
}

// ---------- S5.1: upload ----------
export async function uploadTicket({ user, itineraryId, legId, file }) {
  // Guard checks: itinerary visible and Approved, a file is attached, it is small enough and really a PDF.
  const itinerary = await c2.getItinerary(pool, itineraryId);
  if (!itinerary || !(await canAccessGroup(user, itinerary.group_id))) {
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

  // If the rep chose a leg, it must belong to this itinerary.
  let legIdNum = null;
  if (legId !== undefined && legId !== null && legId !== '') {
    legIdNum = Number(legId);
    const legs = await c2.getLegs(pool, itineraryId);
    if (!Number.isInteger(legIdNum) || !legs.some((l) => l.id === legIdNum)) {
      throw new HttpError(422, 'VALIDATION', 'That leg is not part of this itinerary.', { leg_id: 'Unknown leg' });
    }
  }

  // "Replace ticket": a new upload for the same leg replaces the old one, unless it is already verified
  const previous = legIdNum ? await repo.findByLeg(pool, legIdNum) : null;
  if (previous?.review_status === 'verified') {
    throw new HttpError(409, 'TICKET_VERIFIED', 'This ticket was already verified by the committee.');
  }

  // Save the file first, then the DB row in a transaction. If the DB write fails, delete the stored file
  // again so no orphan files are left. 23505 = unique violation (another upload for the same leg won).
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

  // Start parsing (queued job, or inline fallback) and return the fresh ticket.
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

  // Read the PDF from storage and extract fields, then save them under a row lock.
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
// Check the fields the rep typed in: train number, date (YYYY-MM-DD), time (HH:mm), both stations.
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

  // Gather what the rules need: the itinerary's legs, the minimum transfer time and the other tickets
  // (their confirmed times make the layover checks more accurate).
  const [legs, minTransit, siblings] = await Promise.all([
    c2.getLegs(client, ticket.itinerary_id),
    getMinTransitMinutes(client),
    repo.listByItinerary(client, ticket.itinerary_id),
  ]);
  const siblingFields = new Map(
    siblings.filter((s) => s.id !== ticket.id && s.parse_status === 'parsed' && s.leg_id).map((s) => [s.leg_id, s.parsed_json]),
  );

  // Run the pure rules (ticket.validation.js). If the ticket had no leg yet and the rules found one, link it.
  const result = evaluateTicket({ fields: ticket.parsed_json, legId: ticket.leg_id, legs, minTransitMinutes: minTransit, siblingFields });

  if (!ticket.leg_id && result.leg && !(await repo.findByLeg(client, result.leg.id))) {
    await repo.setLeg(client, ticket.id, result.leg.id);
  }
  await repo.replaceAutoChecks(client, ticket.id, result.checks);

  // Work out the new review status; tell the rep when a ticket becomes flagged.
  const redChecks = result.checks.filter((c) => c.flag_level === 'red');
  const anyRed = redChecks.length > 0 || (await repo.hasManualFlag(client, ticket.id));
  const next = nextReviewStatus(ticket.review_status, anyRed);
  if (next !== ticket.review_status) {
    await repo.setReviewStatus(client, ticket.id, next);
    if (next === 'flagged') await notifyTicketFlagged(client, ticket, redChecks);
  }

  // A ticket uploaded under the wrong leg is not used to re-check the legs around it (its times belong elsewhere).
  const wrongLeg = result.checks.some((c) => c.rule_code === 'LEG_MATCH');
  if (cascade && result.leg && !wrongLeg) {
    // a changed time on this ticket can change the layover shown on the neighbouring legs' tickets
    const neighbours = neighbourLegIds(legs, result.leg.id);
    for (const s of siblings) {
      if (s.parse_status === 'parsed' && neighbours.includes(s.leg_id)) await runChecks(client, s.id, { cascade: false });
    }
  }
}

// ---------- reads ----------
// Each ticket of one itinerary, with its check rows.
export async function listForItinerary({ user, itineraryId }) {
  const itinerary = await c2.getItinerary(pool, itineraryId);
  if (!itinerary || !(await canAccessGroup(user, itinerary.group_id))) {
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

// Committee/head table. Only groups the user can see; 'not_submitted' lists legs with no ticket instead.
export async function listForReview({ user, flaggedOnly, status, groupId, limit = 50, cursor }) {
  const groupIds = await visibleGroupIds(user);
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
// Approve: clear any manual flag, mark verified, notify the rep.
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
    await notifyTicketVerified(client, ticket);
    return toTicketDto(await repo.getTicket(client, ticket.id));
  });
}

// Reject: a reason is required; it is stored as a MANUAL_FLAG check and sent to the rep.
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
