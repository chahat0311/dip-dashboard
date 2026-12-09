// FILE: server/src/controllers/pdfRead.js  (feature: fill the itinerary form from a PDF)
// Re-uses the ticket text extraction from c4-tickets/ticket.parser.js. No database access.
// Client: client/src/components/itinerary/PdfReadButton.jsx on the Itinerary page.

// "Read from PDF" on the itinerary form. The rep uploads a ticket, a hotel booking or a day plan; we read the text
// and return what we could find so the form can be filled in. Nothing is saved: the rep checks the fields and submits.
//   POST /api/v1/pdf-read/:kind   kind = travel | stay | daily   (multipart field "file", PDF up to 10 MB, reps only)
import express from 'express';
import multer from 'multer';
import { requireRole, deny } from '../middleware/accessControl.js';
import { extractText, parseTicketText } from '../components/c4-tickets/ticket.parser.js';
import { TRANSPORT_MODES } from './dailyPlan.js';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');

/** The first date in a piece of text, as YYYY-MM-DD: 12-Jan-2027, 12 January 2027, 12/01/2027 or 2027-01-12. */
export function findDate(s = '') {
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/(\d{1,2})(?:st|nd|rd|th)?[-/ ]([A-Za-z]{3,9})[-/ ,]+(\d{4})/);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[2].slice(0, 3).toLowerCase()])}-${pad(m[1])}`;
  m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  return m ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : null;
}

/** 24-hour HH:MM from "21:35", "9.30 pm", "09:30 AM". */
export function findTime(s = '') {
  const m = s.match(/\b(\d{1,2})[:.](\d{2})\s*(am|pm)?\b/i);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3]?.toLowerCase() === 'pm' && h < 12) h += 12;
  if (m[3]?.toLowerCase() === 'am' && h === 12) h = 0;
  return h < 24 && Number(m[2]) < 60 ? `${pad(h)}:${m[2]}` : null;
}

// The text right after a label such as "Arrival:" (up to 60 characters on the same line).
const after = (text, label) => text.match(new RegExp(`${label}\\*?\\s*[:-]?\\s*([^\\n]{0,60})`, 'i'))?.[1] ?? '';

/** A train/bus/flight ticket -> one travel leg. */
// Mode is guessed from words in the text (flight / bus), otherwise train.
export function readTravel(text) {
  const { fields } = parseTicketText(text);
  const arrival = after(text, 'Arrival');
  const arriveDay = findDate(arrival);
  const arriveTime = findTime(arrival.replace(/\d{1,2}[-/ ][A-Za-z0-9]{1,9}[-/ ,]+\d{4}/, ''));
  return {
    mode: /flight|airline|pnr.*air|boarding pass/i.test(text) ? 'flight' : /bus\b|volvo|redbus/i.test(text) ? 'bus' : 'train',
    train_no: fields.train_no,
    from_station: fields.from_station,
    to_station: fields.to_station,
    depart_at: fields.date && fields.time ? `${fields.date}T${fields.time}` : null,
    arrive_at: arriveDay && arriveTime ? `${arriveDay}T${arriveTime}` : null,
  };
}

/** A hotel / hostel booking -> one stay. */
export function readStay(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const named = text.match(/(?:Hotel|Property|Accommodation|Stay)\s*Name\s*[:-]\s*([^\n]+)/i)?.[1]
    ?? lines.find((l) => /\b(hotel|hostel|resort|inn|homestay|home stay|guest ?house|lodge|residency|villa|zostel)\b/i.test(l) && l.length < 80);
  const address = text.match(/Address\s*[:-]\s*([^\n]+)/i)?.[1] ?? null;
  return {
    name: named ? named.replace(/^(booking confirmation|confirmation)\s*[:-]?\s*/i, '').trim() : null,
    address,
    city: text.match(/\bCity\s*[:-]\s*([A-Za-z .]+)/i)?.[1]?.trim() ?? null,
    location_link: text.match(/https?:\/\/[^\s)]*(?:maps|goo\.gl|g\.page)[^\s)]*/i)?.[0] ?? null,
    check_in: findDate(after(text, 'Check[- ]?in')),
    check_out: findDate(after(text, 'Check[- ]?out')),
  };
}

/** A day plan: "Day 1 - 13 Jan 2027" lines start a day, "09:30 Visit ..." lines are tasks. */
export function readDaily(text) {
  const days = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const date = findDate(line);
    if (/^day\s*\d+/i.test(line) || (date && line.length < 60 && !findTime(line.replace(/\d{4}/, '')))) {
      days.push({ date, title: line.replace(/^day\s*\d+\s*[-–:,]?\s*/i, '').replace(/\d{1,2}[-/ ][A-Za-z0-9]{1,9}[-/ ,]+\d{4}/, '').replace(/^[-–:,\s]+|[-–:,\s]+$/g, '') || null, tasks: [] });
      continue;
    }
    if (!days.length) continue;
    const time = findTime(line);
    const title = line.replace(/^\d{1,2}[:.]\d{2}\s*(am|pm)?\s*[-–:]?\s*/i, '').trim();
    if (!title) continue;
    const mode = TRANSPORT_MODES.find((m) => new RegExp(`\\b(by\\s+)?${m === 'cab' ? '(cab|taxi)' : m}\\b`, 'i').test(title)) ?? null;
    days.at(-1).tasks.push({ time: /^\d{1,2}[:.]\d{2}/.test(line) ? time : null, title, place: null, location_link: null, transport_mode: mode });
  }
  return { days };
}

// Which reader handles each :kind in the URL.
const READERS = { travel: readTravel, stay: readStay, daily: readDaily };
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('file');

// POST /pdf-read/:kind - accept one PDF in memory, check it really starts with %PDF, extract text, read fields.
export function createPdfReadRouter() {
  const router = express.Router();
  router.post('/pdf-read/:kind', requireRole('rep'), (req, res, next) => upload(req, res, (err) => {
    if (err) return deny(res, 422, 'validation', 'Upload one PDF of up to 10 MB.');
    next();
  }), async (req, res) => {
    const read = READERS[req.params.kind];
    if (!read) return deny(res, 404, 'not_found', 'Not found');
    if (!req.file || req.file.buffer.subarray(0, 4).toString() !== '%PDF') return deny(res, 422, 'validation', 'Upload the file as a PDF.');
    let text;
    try {
      text = await extractText(req.file.buffer);
    } catch {
      return deny(res, 422, 'unreadable', 'We could not read that PDF. Fill the fields in by hand.');
    }
    res.json({ fields: read(text) });
  });
  return router;
}
