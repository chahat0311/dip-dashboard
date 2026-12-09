// FILE: c8-past-projects/past-project.import.js  (feature: past projects - spreadsheet import)
// Input: an uploaded .xlsx/.csv (bytes from the head's Import panel). Library: exceljs.
// Output: clean rows + per-row issues + notes, handed back to past-project.service.js importProjects.

// Reads one .xlsx or .csv upload into clean rows. Every sheet of a workbook is read, so one file can carry several years.
//
// Columns (header names are matched loosely, case and punctuation ignored):
//   Project Name  (required)   also: Title, Project, Project Title
//   Year          (required, or the sheet name, e.g. "2023-24")   also: Academic Year
//   Group         (optional)    also: Group No, Group Name, Team
//   Link          (optional)    also: URL, Website, Project Link
//   Sr.No         (optional)    only used as the group number when the file has no Group column
// Other columns (State, City, ...) are ignored.
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { HttpError } from '../../lib/httpError.js';
import { cleanTitle, normalizeGroup, normalizeLink, normalizeYear } from './past-project.clean.js';

const MAX_ROWS = 5000;
// Header spellings we accept for each column, compared after key() strips case and punctuation.
const ALIASES = {
  title: ['projectname', 'project', 'title', 'projecttitle', 'nameoftheproject'],
  year: ['year', 'academicyear', 'batch'],
  group: ['group', 'groupno', 'groupnumber', 'groupname', 'team'],
  link: ['link', 'url', 'website', 'projectlink', 'weblink'],
  srno: ['srno', 'sno', 'serialno', 'slno', 'no'],
};
const key = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Excel cells can be plain values, dates, rich text, hyperlinks or formulas: get the visible text.
function cellText(v) {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    if ('hyperlink' in v) return v.text != null ? cellText(v.text) : v.hyperlink;
    if ('result' in v) return cellText(v.result);
    if ('text' in v) return cellText(v.text);
    return '';
  }
  return String(v);
}
// a link cell may show text ("click here") but point somewhere else: prefer the real target
const cellLink = (v) => (v && typeof v === 'object' && v.hyperlink ? v.hyperlink : cellText(v));

// CSV: guess the delimiter (; or ,) from the first line. XLSX: load directly.
async function loadWorkbook(buffer, filename) {
  const wb = new ExcelJS.Workbook();
  if (/\.csv$/i.test(filename)) {
    const firstLine = buffer.toString('utf8', 0, 2000).split('\n')[0] ?? '';
    const delimiter = (firstLine.match(/;/g) ?? []).length > (firstLine.match(/,/g) ?? []).length ? ';' : ',';
    await wb.csv.read(Readable.from(buffer), { parserOptions: { delimiter } });
  } else {
    await wb.xlsx.load(buffer);
  }
  return wb;
}

// Look in the first 10 rows for the header row (the one with a project-name column).
function findColumns(ws) {
  for (let r = 1; r <= Math.min(ws.rowCount, 10); r += 1) {
    const cols = {};
    ws.getRow(r).eachCell({ includeEmpty: false }, (cell, c) => {
      const k = key(cellText(cell.value));
      for (const [field, names] of Object.entries(ALIASES)) if (cols[field] == null && names.includes(k)) cols[field] = c;
    });
    if (cols.title != null) return { headerRow: r, cols };
  }
  return null;
}

/** @returns {{rows: Array, issues: Array, notes: string[], sheets: string[]}} */
export async function parseSpreadsheet(buffer, filename) {
  let wb;
  try {
    wb = await loadWorkbook(buffer, filename);
  } catch {
    throw new HttpError(422, 'UNREADABLE_FILE', 'We could not read that file. Save it as .xlsx or .csv and try again.');
  }

  const rows = [];
  const issues = [];
  const notes = [];
  const sheets = [];

  // Read every sheet. A sheet name like "2023-24" is used as the year when the Year cell is empty.
  for (const ws of wb.worksheets) {
    const found = findColumns(ws);
    if (!found) {
      notes.push(`Sheet "${ws.name}" was skipped: no "Project Name" column found.`);
      continue;
    }
    sheets.push(ws.name);
    const { headerRow, cols } = found;
    const sheetYear = normalizeYear(ws.name);
    if (cols.group == null && cols.srno != null) {
      notes.push(`Sheet "${ws.name}" has no Group column, so Sr.No was used as the group number (Group 1, Group 2, ...).`);
    } else if (cols.group == null) {
      notes.push(`Sheet "${ws.name}" has no Group column, so these projects have no group.`);
    }

    // One data row: skip blank rows, then validate title, year, group and link. Bad rows go to `issues`.
    for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const raw = (field) => (cols[field] != null ? row.getCell(cols[field]).value : null);
      const title = cleanTitle(cellText(raw('title')));
      const yearText = cellText(raw('year')).trim();
      if (!title && !yearText && !cellText(raw('group')).trim() && !cellText(raw('link')).trim()) continue; // blank row
      if (rows.length >= MAX_ROWS) throw new HttpError(422, 'TOO_MANY_ROWS', `Upload at most ${MAX_ROWS} rows at a time.`);

      const at = { sheet: ws.name, row: r };
      if (title.length < 3) { issues.push({ ...at, reason: 'Missing project name' }); continue; }

      const year = normalizeYear(yearText) ?? (yearText ? null : sheetYear);
      if (!year) { issues.push({ ...at, title, reason: `Year "${yearText}" is not like 2023-24` }); continue; }

      let group = cols.group != null ? normalizeGroup(cellText(raw('group'))) : null;
      if (cols.group == null && cols.srno != null) {
        const n = Number(cellText(raw('srno')));
        if (Number.isInteger(n) && n > 0) group = `Group ${n}`;
      }

      const link = normalizeLink(cols.link != null ? cellLink(raw('link')) : '');
      if (link.error) { issues.push({ ...at, title, reason: link.error }); continue; }

      rows.push({ ...at, title, year, group, link: link.value });
    }
  }
  if (!sheets.length) {
    throw new HttpError(422, 'NO_PROJECT_COLUMN', 'No "Project Name" column found. Download the template to see the columns.');
  }
  return { rows, issues, notes, sheets };
}
