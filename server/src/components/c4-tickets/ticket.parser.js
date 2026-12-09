// FILE: c4-tickets/ticket.parser.js  (feature: read fields out of a ticket PDF)
// Input: the PDF bytes (from storage). Output: { fields: {train_no, date, time, from_station, to_station}, missing: [...] }.
// Used by: ticket.service.js processTicket (on the worker) and controllers/pdfRead.js (the itinerary form's
// "read from PDF" button). Library: pdfjs-dist (text extraction only, no OCR).

// Ticket reading (A3 D9): text extraction with pdfjs-dist + rule-based matching. No OCR.
// E-tickets are text PDFs. When a field cannot be read with confidence it is reported as missing and the
// Rep confirms it (parse_status = needs_confirmation). Tune the patterns below against your real sample tickets.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const MAX_PAGES = 5;
const PARSE_TIMEOUT_MS = 15_000; // A3 3.8: PDF parsing in the worker with a time limit
const REQUIRED = ['train_no', 'date', 'time', 'from_station', 'to_station'];
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const STOP = 'To|Start|Boarding|Departure|Reservation|Arrival|Date|Class|Quota|Train|PNR|Passenger|Distance|Ticket|Resv|Reserved';

// Open the PDF (at most 5 pages, 15 s time limit) and turn each page's text pieces into lines.
export async function extractText(buffer) {
  const task = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
    verbosity: 0,
  });
  const timer = setTimeout(() => task.destroy().catch(() => {}), PARSE_TIMEOUT_MS);
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n += 1) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      pages.push(itemsToLines(content.items));
    }
    await pdf.destroy();
    return pages.join('\n');
  } finally {
    clearTimeout(timer);
  }
}

// pdf.js gives text pieces with x/y positions. Pieces whose y is within 2.5 units are the same line;
// lines are ordered top to bottom and pieces left to right.
function itemsToLines(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const x = it.transform[4];
    const y = it.transform[5];
    let row = rows.find((r) => Math.abs(r.y - y) <= 2.5);
    if (!row) {
      row = { y, parts: [] };
      rows.push(row);
    }
    row.parts.push({ x, str: it.str.trim() });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.str).join(' '))
    .join('\n');
}

// Build "YYYY-MM-DD", or null if the day does not exist (e.g. 31/02).
const isoDate = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
};

// First date in a string: "12-Jan-2027" style, else "12/01/2027" style.
function firstDate(s) {
  let m = s.match(/(\d{1,2})[-/ ]([A-Za-z]{3,9})[-/ ,]+(\d{4})/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mon) return isoDate(Number(m[3]), mon, Number(m[1]));
  }
  m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); // dd/mm/yyyy (A2 F3)
  return m ? isoDate(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

function findDate(flat) {
  // 1. a date right after a journey/departure label (stop at "Arrival" so we never read the arrival date)
  const labelled = flat.match(/(?:Date of Journey|Journey Date|Departure\*?(?: Date)?|Start Date)\s*[:-]?\s*(.{0,45})/i);
  if (labelled) {
    const found = firstDate(labelled[1].split(/Arrival/i)[0]);
    if (found) return found;
  }
  // 2. otherwise accept a single distinct date once booking / issue dates are ignored
  const dates = new Set();
  const re = /(\d{1,2})[-/ ]([A-Za-z]{3,9}|\d{1,2})[-/ .,]+(\d{4})/g;
  let m;
  while ((m = re.exec(flat))) {
    const context = flat.slice(Math.max(0, m.index - 30), m.index);
    if (/book|transaction|issue|print|generated/i.test(context)) continue;
    const d = firstDate(m[0]);
    if (d) dates.add(d);
  }
  return dates.size === 1 ? [...dates][0] : null;
}

// Departure time, e.g. "Departure* 21:35" or "9.35 pm" -> "21:35".
function findTime(flat) {
  const m = flat.match(
    /Departure\*?(?: Time)?\s*[:-]?\s*(?:\d{1,2}[-/ ][A-Za-z0-9]{1,9}[-/ ,]+\d{4}\s*)?(\d{1,2})[:.](\d{2})\s*(am|pm)?/i,
  );
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const suffix = m[3]?.toLowerCase();
  if (suffix === 'pm' && h < 12) h += 12;
  if (suffix === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

// 5-digit train number, tried with several label patterns, most specific first.
function findTrainNo(flat) {
  const patterns = [
    /Train\s*(?:No\.?|Number)\s*\.?\s*\/?\s*(?:Name)?\s*[:-]?\s*(\d{5})\b/i,
    /\b(\d{5})\s*\/\s*[A-Z][A-Z .-]{3,}/,
    /\bTrain[^\d]{0,40}(\d{5})\b/i,
  ];
  for (const p of patterns) {
    const m = flat.match(p);
    if (m) return m[1];
  }
  return null;
}

// Generic "From: X" / "To: Y" station patterns for non-IRCTC tickets. A name stops at the next known label.
const NAME = "([A-Za-z][A-Za-z .&'()\\-]{1,60}?)";
const FROM_RE = new RegExp(`\\b(?:From(?:\\s*Station)?|Boarding\\s*(?:At|Station))\\s*[:-]?\\s*${NAME}(?=\\s+(?:${STOP})\\b|\\s*$)`, 'i');
const TO_RE = new RegExp(`\\bTo\\b\\s*[:-]?\\s*${NAME}(?=\\s+(?:${STOP})\\b|\\s*$)`); // case-sensitive on purpose

const cleanStation = (s) => {
  const out = s?.replace(/\s+/g, ' ').replace(/[\s:-]+$/, '').trim();
  return out && out.length >= 3 ? out.slice(0, 80) : null;
};

// IRCTC e-tickets (ERS) put the labels on one line ("Booked from  [Boarding At]  To") and the stations on the next,
// e.g. "MADGAON (MAO)  MADGAON (MAO)  VASAI ROAD (BSR)". The first station is where the journey starts, the
// last is where it ends (a middle one is the boarding point).
const STATION_WITH_CODE = /([A-Z][A-Z0-9 .'&-]*?[A-Z0-9.])\s*\(([A-Z0-9]{2,6})\)/g;
export function findErsStations(text) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (!/booked\s+from/i.test(lines[i])) continue;
    for (const line of lines.slice(i, i + 3)) {
      const found = [...line.matchAll(STATION_WITH_CODE)].map((m) => `${m[1].trim()} (${m[2]})`);
      if (found.length >= 2) return { from: found[0], to: found.at(-1) };
    }
  }
  return null;
}

// Run every finder on the text; IRCTC layout wins for stations when present. `missing` lists empty fields.
export function parseTicketText(text) {
  const flat = text.replace(/\s+/g, ' ');
  const ers = findErsStations(text);
  const fields = {
    train_no: findTrainNo(flat),
    date: findDate(flat),
    time: findTime(flat),
    from_station: ers?.from ?? cleanStation(flat.match(FROM_RE)?.[1]),
    to_station: ers?.to ?? cleanStation(flat.match(TO_RE)?.[1]),
  };
  return { fields, missing: REQUIRED.filter((k) => !fields[k]) };
}

/** Never throws for a bad PDF: the caller treats {missing: all} as "Rep must confirm". */
export async function parseTicketPdf(buffer) {
  try {
    return parseTicketText(await extractText(buffer));
  } catch (err) {
    return {
      fields: Object.fromEntries(REQUIRED.map((k) => [k, null])),
      missing: [...REQUIRED],
      error: String(err?.message ?? err).slice(0, 200),
    };
  }
}
