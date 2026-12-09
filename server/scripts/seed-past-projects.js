// FILE: server/scripts/seed-past-projects.js  (run with `npm run seed:past-projects`)
// Loads the past-projects archive from a spreadsheet (default seed/Data_2023-24.xlsx) into past_projects,
// using the same parser and upsert as the head's Import panel (c8-past-projects).

// One-off load of the starting data straight into the database (no login needed):
//   DATABASE_URL=postgres://... npm run seed
//   DATABASE_URL=postgres://... node scripts/seed-past-projects.js path/to/file.xlsx
// Safe to run twice: existing projects are matched by year + title and are not duplicated.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { pool } from '../src/db/index.js';
import { titleKey } from '../src/components/c8-past-projects/past-project.clean.js';
import { parseSpreadsheet } from '../src/components/c8-past-projects/past-project.import.js';
import { upsertMany } from '../src/components/c8-past-projects/past-project.repository.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/seed-past-projects.js <file.xlsx|file.csv>');
  process.exit(1);
}

// Parse, drop duplicates (same year + title), upsert, then print counts, notes and skipped rows.
const parsed = await parseSpreadsheet(fs.readFileSync(file), path.basename(file));
const unique = new Map();
for (const r of parsed.rows) unique.set(`${r.year}|${titleKey(r.title)}`, { ...r, titleKey: titleKey(r.title) });

const counts = await upsertMany(pool, [...unique.values()]);
console.log(`Read ${parsed.rows.length} rows from sheets: ${parsed.sheets.join(', ')}`);
console.log(counts);
for (const n of parsed.notes) console.log('Note:', n);
for (const i of parsed.issues) console.log(`Skipped ${i.sheet} row ${i.row}: ${i.reason}`);
await pool.end();
