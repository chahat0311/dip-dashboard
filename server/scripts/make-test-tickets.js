// FILE: server/scripts/make-test-tickets.js  (developer tool, not part of the app)
// Writes two sample ticket PDFs into the current folder to test ticket upload by hand:
// one that matches the seeded G01 leg and one with a wrong date (should be flagged red).

// Generates two text-PDF tickets for the S5.1 / S5.2 manual test (needs devDependency pdfkit).
//   node scripts/make-test-tickets.js
// Edit MATCHING to equal your approved test leg; the second ticket has a wrong date, so it must flag red.
import fs from 'node:fs';
import PDFDocument from 'pdfkit';

const MATCHING = { trainNo: '12991', trainName: 'UDAIPUR EXP', date: '12-Jan-2027', dep: '21:35', from: 'PUNE JN (PUNE)', to: 'JAIPUR JN (JP)' };
const MISMATCH = { ...MATCHING, date: '13-Jan-2027' }; // wrong date

function write(file, t) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  doc.pipe(fs.createWriteStream(file));
  doc.fontSize(16).text('Electronic Reservation Slip (ERS)', { underline: true }).moveDown();
  doc.fontSize(11);
  doc.text(`Train No./Name: ${t.trainNo} / ${t.trainName}`);
  doc.text(`Date of Journey: ${t.date}`);
  doc.text(`Departure*: ${t.dep}`);
  doc.text(`From: ${t.from}`);
  doc.text(`To: ${t.to}`);
  doc.text('Class: SLEEPER (SL)');
  doc.end();
}

write('ticket-matching.pdf', MATCHING);
write('ticket-wrong-date.pdf', MISMATCH);
console.log('wrote ticket-matching.pdf and ticket-wrong-date.pdf');
