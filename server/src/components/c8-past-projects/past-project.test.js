// FILE: c8-past-projects/past-project.test.js  (tests, run by `npm test` in server/)
// Checks the cleaning helpers and the spreadsheet import, including the real seed/Data_2023-24.xlsx file.

// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { cleanTitle, normalizeGroup, normalizeLink, normalizeYear, titleKey } from './past-project.clean.js';
import { parseSpreadsheet } from './past-project.import.js';

test('cleanTitle removes wrapping quotes, stray commas and extra spaces', () => {
  assert.equal(cleanTitle('\u201CThe Goan Mando: Memories from Melodies\u201D,'), 'The Goan Mando: Memories from Melodies');
  assert.equal(cleanTitle('"\u201CThe Golden Fibre Industry\u201D"'), 'The Golden Fibre Industry');
  assert.equal(cleanTitle(' \u201C India\u2019s little France: cafes'), 'India\u2019s little France: cafes');
  assert.equal(cleanTitle("Weddings of Rajasthan''"), 'Weddings of Rajasthan');
  assert.equal(cleanTitle('Behind the Filters:  Decoding'), 'Behind the Filters: Decoding');
});

test('normalizeYear', () => {
  assert.equal(normalizeYear('2023-24'), '2023-24');
  assert.equal(normalizeYear('2023-2024'), '2023-24');
  assert.equal(normalizeYear('2022/23'), '2022-23');
  assert.equal(normalizeYear(2024), '2024');
  assert.equal(normalizeYear('last year'), null);
});

test('normalizeGroup', () => {
  assert.equal(normalizeGroup('7'), 'Group 7');
  assert.equal(normalizeGroup('2.0'), 'Group 2');
  assert.equal(normalizeGroup('group 07'), 'Group 7');
  assert.equal(normalizeGroup('Alpha'), 'Alpha');
  assert.equal(normalizeGroup('  '), null);
});

test('normalizeLink accepts http(s) only and adds https://', () => {
  assert.equal(normalizeLink('example.org/p').value, 'https://example.org/p');
  assert.equal(normalizeLink('').value, null);
  assert.ok(normalizeLink('javascript:alert(1)').error);
  assert.ok(normalizeLink('mailto:a@b.co').error);
  assert.ok(normalizeLink('not a link').error);
});

test('titleKey ignores case and punctuation, keeps other scripts', () => {
  assert.equal(titleKey("Gatka: A Weapon of Peace"), titleKey('gatka a weapon of peace!'));
  assert.ok(titleKey('Ahilyabai ki \u0915\u0939\u093E\u0928\u0940').includes('\u0915'));
});

test('the supplied Data_2023-24.xlsx reads cleanly', async () => {
  const file = fileURLToPath(new URL('../../../seed/Data_2023-24.xlsx', import.meta.url));
  const { rows, issues, sheets } = await parseSpreadsheet(fs.readFileSync(file), 'Data_2023-24.xlsx');
  assert.deepEqual(sheets, ['2023-24', '2022-23']);
  assert.deepEqual(issues, []);
  assert.equal(rows.filter((r) => r.year === '2023-24').length, 50);
  assert.equal(rows.filter((r) => r.year === '2022-23').length, 38);
  assert.ok(rows.every((r) => !/^["\u201C]|["\u201D,]$/.test(r.title)));
  assert.equal(rows[0].group, 'Group 1'); // no Group column: Sr.No is used
});

test('csv with Group and Link columns, hyperlink cells and a bad link', async () => {
  const csv = 'Project Name,Year,Group,Link\nAlpha project,2024-25,3,example.org/alpha\nBeta project,2024-25,Group 4,ftp://x\n';
  const { rows, issues } = await parseSpreadsheet(Buffer.from(csv), 'new.csv');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].group, rows[0].link], ['Group 3', 'https://example.org/alpha']);
  assert.equal(issues.length, 1);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('2024-25');
  ws.addRow(['Title', 'Group', 'Website']);
  ws.addRow(['Gamma project', 5, { text: 'see site', hyperlink: 'https://example.org/gamma' }]);
  const out = await parseSpreadsheet(Buffer.from(await wb.xlsx.writeBuffer()), 'new.xlsx');
  assert.deepEqual([out.rows[0].year, out.rows[0].group, out.rows[0].link], ['2024-25', 'Group 5', 'https://example.org/gamma']);
});
