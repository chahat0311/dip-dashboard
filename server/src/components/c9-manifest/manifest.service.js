// FILE: c9-manifest/manifest.service.js  (feature: Excel travel manifest - rules + building the file)
// Called by: manifest.controller.js (requests, status, download) and manifest.worker.js (building the file).
// Reads: manifest.repository.js (legs + delays), services/departures.js (students leaving / returning).
// Writes: the .xlsx to storage (services/storage.js) and the job row in export_jobs.
// Library: exceljs builds the workbook.

// C9 Manifest Export (S2.1): Excel manifest of approved itineraries, < 10 s. Three sheets, earliest first:
//   Students leaving and Students returning (one row per student, with housing block), By time (how many leave
//   and come back when, per block), All legs.
// Default path: queue a high-priority pg-boss job. Fallback (A3 3.5): generate synchronously inside the request
// when the queue is unavailable or MANIFEST_SYNC=true.
import ExcelJS from 'exceljs';
import { pool } from '../../db/index.js';
import { HttpError } from '../../lib/httpError.js';
import { istDate, istTime, to12h } from '../../lib/ist.js';
import { enqueue, QUEUES } from '../../jobs/boss.js';
import { visibleGroupIds } from '../../services/scope.js';
import { newKey, putObject, signedUrl } from '../../services/storage.js';
import * as repo from './manifest.repository.js';
import { byTime, studentTravel } from '../../services/departures.js';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DELAY_HIGHLIGHT_MINUTES = 30; // A1 US1: delays over 30 minutes are highlighted
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Job shape sent to the client; download_url appears only when the file is ready.
export const toJobDto = (job) => ({
  id: job.id,
  format: job.format,
  from_date: job.from_date,
  to_date: job.to_date,
  status: job.status,
  created_at: job.created_at,
  generated_at: job.generated_at,
  ...(job.status === 'ready' && { download_url: `/api/v1/exports/${job.id}/download` }),
  ...(job.status === 'failed' && { error: 'The export could not be generated.' }),
});

function parseOptionalDate(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (!ISO_DATE.test(String(value)) || Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())) {
    throw new HttpError(422, 'VALIDATION', 'Use a valid date.', { [field]: 'Use the format yyyy-mm-dd' });
  }
  return String(value);
}

// Validate input, save a job row, then queue it (or build it right away when the queue is down).
export async function requestManifest({ user, format = 'xlsx', from, to }) {
  if (format === 'pdf') {
    throw new HttpError(422, 'FORMAT_NOT_AVAILABLE', 'PDF export is not available yet. Use Excel.', { format: 'Use xlsx' });
  }
  if (format !== 'xlsx') throw new HttpError(422, 'VALIDATION', 'Format must be xlsx.', { format: 'Use xlsx' });
  const fromDate = parseOptionalDate(from, 'from');
  const toDate = parseOptionalDate(to, 'to');
  if (fromDate && toDate && fromDate > toDate) {
    throw new HttpError(422, 'VALIDATION', 'The start date is after the end date.', { from: 'Must be on or before the end date' });
  }

  // scope is fixed at request time: the head sees all approved groups, committee its assigned groups
  const groupIds = await visibleGroupIds(user);
  const job = await repo.insertJob(pool, { requestedBy: user.id, format, fromDate, toDate });

  const payload = { jobId: job.id, groupIds };
  const forceSync = process.env.MANIFEST_SYNC === 'true';
  const jobId = forceSync
    ? null
    : await enqueue(QUEUES.manifestExport, payload, { priority: 10, retryLimit: 0, expireInSeconds: 60 });
  if (!jobId) await generateManifest(payload);

  return toJobDto(await repo.getJob(pool, job.id));
}

/** Worker entry point (also used inline). Marks the job failed and rethrows so the failure is visible. */
export async function generateManifest({ jobId, groupIds }) {
  const job = await repo.getJob(pool, jobId);
  if (!job || job.status === 'ready') return;
  if (!(await repo.markRunning(pool, jobId))) return;
  try {
    const range = { groupIds, fromDate: job.from_date, toDate: job.to_date };
    const [rows, leaving, returning] = await Promise.all([
      repo.fetchManifestRows(pool, range),
      studentTravel(pool, { ...range, which: 'leaving' }),
      studentTravel(pool, { ...range, which: 'returning' }),
    ]);
    const buffer = await buildWorkbook(rows, leaving, returning);
    const key = newKey('exports', 'xlsx');
    await putObject(key, buffer, XLSX_MIME);
    await repo.markReady(pool, jobId, key);
  } catch (err) {
    await repo.markFailed(pool, jobId, err.message);
    throw err;
  }
}

// Bold white header row on dark blue, with Excel filter buttons.
function styleHeader(ws) {
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B4A7D' } }; });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };
}

const legLabel = (r) => `${r.mode ? r.mode[0].toUpperCase() + r.mode.slice(1) : 'Travel'}${r.train_no ? ` ${r.train_no}` : ''}`;
const ist = (when) => new Date(`${istDate(when)}T00:00:00Z`); // UTC midnight so Excel shows the IST calendar date

// One row per student, earliest first, with their housing block.
function studentSheet(wb, name, rows, place) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'Date', key: 'date', width: 13, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Time', key: 'time', width: 11 },
    { header: 'Student', key: 'student', width: 24 },
    { header: 'Housing block', key: 'block', width: 15 },
    { header: 'Group', key: 'group', width: 40 },
    { header: 'From', key: 'from', width: 24 },
    { header: 'To', key: 'to', width: 24 },
    { header: 'Travel', key: 'travel', width: 16 },
  ];
  for (const r of rows) {
    ws.addRow({
      date: ist(r.at), time: to12h(istTime(r.at)), student: `${r.student}${r.is_rep ? ' (GR)' : ''}`,
      block: r.housing_block, group: `${r.group_code} - ${r.group_title}`,
      from: place(r.from_station, r.from_city), to: place(r.to_station, r.to_city), travel: legLabel(r),
    });
  }
  styleHeader(ws);
}

async function buildWorkbook(rows, leaving, returning) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DIP Dashboard';
  wb.created = new Date();
  const place = (station, city) => [station, city].filter(Boolean).join(', ');

  // 1 and 2. Every student leaving campus, and coming back, earliest first.
  studentSheet(wb, 'Students leaving', leaving, place);
  studentSheet(wb, 'Students returning', returning, place);

  // 3. How many students leave and come back at each date and time, with the split by housing block.
  const tm = wb.addWorksheet('By time', { views: [{ state: 'frozen', ySplit: 1 }] });
  const blocks = [...new Set([...leaving, ...returning].map((r) => r.housing_block))].sort();
  tm.columns = [
    { header: 'Date', key: 'date', width: 13, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Time', key: 'time', width: 11 },
    { header: 'Direction', key: 'direction', width: 12 },
    { header: 'Students', key: 'students', width: 10 },
    { header: 'Groups', key: 'groups', width: 18 },
    ...blocks.map((b) => ({ header: b, key: b, width: 11 })),
  ];
  const slots = [
    ...byTime(leaving).map((x) => ({ ...x, direction: 'Leaving' })),
    ...byTime(returning).map((x) => ({ ...x, direction: 'Returning' })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  for (const slot of slots) {
    tm.addRow({ date: ist(slot.at), time: to12h(istTime(slot.at)), direction: slot.direction, students: slot.students,
      groups: slot.groups.join(', '), ...Object.fromEntries(blocks.map((b) => [b, slot.blocks[b] ?? 0])) });
  }
  styleHeader(tm);

  // 4. Every leg of every approved trip, by date then group (the original manifest).
  const ws = wb.addWorksheet('All legs', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'Date', key: 'date', width: 13, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Group', key: 'group', width: 22 },
    { header: 'Leg/Mode', key: 'leg', width: 20 },
    { header: 'From Station/City', key: 'from', width: 30 },
    { header: 'To Station/City', key: 'to', width: 30 },
    { header: 'Departure Time', key: 'dep', width: 16 },
    { header: 'Arrival Time', key: 'arr', width: 18 },
    { header: 'Reported Delay', key: 'delay', width: 16 },
  ];
  for (const r of rows) {
    const departDate = istDate(r.depart_at);
    const dayShift = Math.round((Date.parse(`${istDate(r.arrive_at)}T00:00:00Z`) - Date.parse(`${departDate}T00:00:00Z`)) / 86_400_000);
    const delay = r.delay_minutes > 0 ? r.delay_minutes : null;
    const added = ws.addRow({
      date: new Date(`${departDate}T00:00:00Z`), // UTC midnight so Excel shows the IST calendar date
      group: [r.group_code, r.group_title].filter(Boolean).join(' - '),
      leg: `Leg ${r.seq} - ${r.mode ? r.mode[0].toUpperCase() + r.mode.slice(1) : 'Travel'}${r.train_no ? ` ${r.train_no}` : ''}`,
      from: place(r.from_station, r.from_city),
      to: place(r.to_station, r.to_city),
      dep: to12h(istTime(r.depart_at)),
      arr: `${to12h(istTime(r.arrive_at))}${dayShift > 0 ? ` (+${dayShift})` : ''}`,
      delay: delay ? `${delay} min` : '',
    });
    if (delay > DELAY_HIGHLIGHT_MINUTES) added.getCell('delay').font = { bold: true, color: { argb: 'FFC62828' } };
  }
  styleHeader(ws);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------- status / download ----------
export async function getExport({ user, id }) {
  const job = await repo.getJobForRequester(pool, id, user.id);
  if (!job) throw new HttpError(404, 'NOT_FOUND', 'Export not found');
  return toJobDto(job);
}

export async function getDownloadUrl({ user, id }) {
  const job = await repo.getJobForRequester(pool, id, user.id);
  if (!job) throw new HttpError(404, 'NOT_FOUND', 'Export not found');
  if (job.status !== 'ready' || !job.file_key) throw new HttpError(409, 'EXPORT_NOT_READY', 'The export is not ready yet.');
  const stamp = istDate(job.generated_at ?? job.created_at);
  return signedUrl(job.file_key, { ttlSeconds: 300, downloadName: `DIP-manifest-${stamp}.xlsx` });
}

export async function listExports({ user, limit = 10 }) {
  const take = Math.min(Math.max(Number(limit) || 10, 1), 50);
  return (await repo.listRecent(pool, user.id, take)).map(toJobDto);
}
