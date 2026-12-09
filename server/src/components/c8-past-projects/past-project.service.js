// FILE: c8-past-projects/past-project.service.js  (feature: past projects - rules)
// Called by: past-project.controller.js. Uses past-project.repository.js (SQL), past-project.clean.js
// (cleaning) and past-project.import.js (spreadsheets). Writes are head-only (checked in the controller).

import { pool } from '../../db/index.js';
import { HttpError } from '../../lib/httpError.js';
import { cleanTitle, normalizeGroup, normalizeLink, normalizeYear, titleKey } from './past-project.clean.js';
import { parseSpreadsheet } from './past-project.import.js';
import * as repo from './past-project.repository.js';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export { MAX_UPLOAD_BYTES };

// Shape sent to the client. 23505 (unique year + title) becomes a friendly 409 duplicate error.
const toDto = (r) => ({ id: r.id, title: r.title, year: r.year_label, group: r.group_label, link_url: r.link_url, theme: r.theme });
const notFound = () => new HttpError(404, 'NOT_FOUND', 'Project not found');
const duplicate = () => new HttpError(409, 'DUPLICATE_PROJECT', 'A project with this title already exists for that year.', { title: 'Already listed for this year' });

// ---------- reads ----------
// Offset paging: cursor = how many rows were already shown.
export async function listProjects({ year, group, theme, sort, limit, cursor }) {
  const take = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const offset = Math.max(Number.parseInt(cursor, 10) || 0, 0);
  const rows = await repo.list(pool, { year: year || null, group: group || null, theme: theme || null, sort, limit: take, offset });
  const page = rows.slice(0, take);
  return {
    items: page.map(toDto),
    total: rows[0]?.total ?? 0,
    next_cursor: rows.length > take ? String(offset + take) : null,
  };
}

export const getFilters = () => repo.filterOptions(pool);

// ---------- single-entry writes (Head) ----------
// Clean and check a form body. For an edit, `base` holds the current values so missing fields stay as they are.
function validate(body, base = {}) {
  const errors = {};
  const out = {};

  const title = cleanTitle(body.title ?? base.title);
  if (title.length < 3 || title.length > 500) errors.title = 'Enter the project title (3 to 500 characters).';
  out.title = title;
  out.titleKey = titleKey(title);

  out.year = normalizeYear(body.year ?? base.year);
  if (!out.year) errors.year = 'Enter the year like 2023-24.';

  out.group = 'group' in body ? normalizeGroup(body.group) : (base.group ?? null);

  if ('link_url' in body) {
    const link = normalizeLink(body.link_url);
    if (link.error) errors.link_url = link.error;
    out.link = link.value ?? null;
  } else {
    out.link = base.link_url ?? null;
  }
  if (Object.keys(errors).length) throw new HttpError(422, 'VALIDATION', 'Check the highlighted fields.', errors);
  return out;
}

export async function createProject(body) {
  try {
    return toDto(await repo.insert(pool, validate(body)));
  } catch (err) {
    if (err.code === '23505') throw duplicate();
    throw err;
  }
}

export async function updateProject(id, body) {
  const current = await repo.getById(pool, id);
  if (!current) throw notFound();
  const merged = validate(body, { title: current.title, year: current.year_label, group: current.group_label, link_url: current.link_url });
  try {
    return toDto(await repo.update(pool, id, merged));
  } catch (err) {
    if (err.code === '23505') throw duplicate();
    throw err;
  }
}

export async function deleteProject(id) {
  if (!(await repo.remove(pool, id))) throw notFound();
}

// ---------- file import (Head) ----------
function checkUpload(file) {
  if (!file) throw new HttpError(422, 'VALIDATION', 'Choose an .xlsx or .csv file.', { file: 'Required' });
  const name = file.originalname ?? '';
  const isXlsx = /\.xlsx$/i.test(name);
  const isCsv = /\.csv$/i.test(name);
  if (!isXlsx && !isCsv) {
    throw new HttpError(415, 'UNSUPPORTED_TYPE', 'Upload an .xlsx or .csv file. (Older .xls files: save as .xlsx first.)');
  }
  // content check, not just the name: .xlsx is a zip ("PK"), a .csv must be text
  const head = file.buffer.subarray(0, 4);
  if (isXlsx && !(head[0] === 0x50 && head[1] === 0x4b)) throw new HttpError(415, 'UNSUPPORTED_TYPE', 'That file is not a real .xlsx workbook.');
  if (isCsv && file.buffer.subarray(0, 2000).includes(0)) throw new HttpError(415, 'UNSUPPORTED_TYPE', 'That file is not a text .csv file.');
}

/** dryRun = true runs the whole import inside a transaction and rolls it back, so the counts are exact but nothing changes. */
export async function importProjects({ file, dryRun }) {
  checkUpload(file);
  const parsed = await parseSpreadsheet(file.buffer, file.originalname);

  // the same project twice in one file: keep the first, the second is only counted
  const seen = new Map();
  let duplicatesInFile = 0;
  for (const row of parsed.rows) {
    const k = `${row.year}|${titleKey(row.title)}`;
    if (seen.has(k)) { duplicatesInFile += 1; continue; }
    seen.set(k, { ...row, titleKey: titleKey(row.title) });
  }
  const rows = [...seen.values()];
  if (!rows.length) {
    throw new HttpError(422, 'NO_ROWS', 'No usable rows were found in that file.', { issues: parsed.issues.slice(0, 20) });
  }

  // Upsert all rows in one transaction; a dry run rolls it back so the head sees the counts first.
  const client = await pool.connect();
  let counts;
  try {
    await client.query('BEGIN');
    counts = await repo.upsertMany(client, rows);
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  return {
    dry_run: Boolean(dryRun),
    rows_read: parsed.rows.length + parsed.issues.length,
    ...counts,
    skipped: parsed.issues.length,
    duplicates_in_file: duplicatesInFile,
    sheets: parsed.sheets,
    notes: parsed.notes,
    issues: parsed.issues.slice(0, 50),
  };
}
