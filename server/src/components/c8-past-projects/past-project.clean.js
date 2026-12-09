// FILE: c8-past-projects/past-project.clean.js  (feature: past projects archive - cleaning helpers)
// Pure functions, no database. Used by past-project.service.js (add/edit form) and past-project.import.js
// (spreadsheet upload), and tested in past-project.test.js.

// Pure cleaning / validation helpers for past-project rows (used by both the form and the file import).
// Real data is messy: wrapping curly quotes, trailing commas, "2023-24" vs "2023-2024", links typed without https://.
const QUOTES = '"\'\u2018\u2019\u201C\u201D\u00AB\u00BB';
const LEADING = new RegExp(`^[\\s${QUOTES}]+`);
const TRAILING = new RegExp(`[\\s${QUOTES},;]+$`);

// Collapse spaces, then strip quotes/commas from both ends of a title.
export function cleanTitle(raw) {
  return String(raw ?? '')
    .replace(/[\s\u00A0]+/g, ' ')
    .trim()
    .replace(LEADING, '')
    .replace(TRAILING, '');
}

/** Letters and digits only, any script. Two spellings of the same title in the same year collide on purpose. */
export const titleKey = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** '2023-24', '2023-2024', '2023/24', '2023 – 24' -> '2023-24'. A bare '2024' stays '2024'. Otherwise null. */
export function normalizeYear(raw) {
  const s = String(raw ?? '').trim();
  let m = s.match(/(\d{4})\s*[-\u2013\u2014/]\s*(\d{2,4})/);
  if (m) {
    const start = Number(m[1]);
    return start >= 1990 && start <= 2100 ? `${m[1]}-${m[2].slice(-2)}` : null;
  }
  m = s.match(/^(\d{4})$/);
  return m && Number(m[1]) >= 1990 && Number(m[1]) <= 2100 ? m[1] : null;
}

/** '7', 7, 'G7', 'group 07' -> 'Group 7'. Anything else is kept as typed (max 60 characters). */
export function normalizeGroup(raw) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const m = s.match(/^(?:group|grp|g)?\s*0*(\d+)(?:\.0+)?$/i);
  return m ? `Group ${m[1]}` : s.slice(0, 60);
}

/** Returns {value} (null when empty) or {error}. Only http(s) links are accepted; "example.org/x" gets https://. */
export function normalizeLink(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { value: null };
  if (s.length > 2048) return { error: 'The link is too long.' };
  try {
    // "mailto:x" and "javascript:x" carry a scheme; "example.org:8080/x" is a host with a port
    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/\s:]+:\d+(\/|$)/.test(s);
    const url = new URL(hasScheme ? s : `https://${s}`);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.') || url.username || url.password) {
      return { error: 'Enter a web address such as https://example.org/project.' };
    }
    return { value: url.toString() };
  } catch {
    return { error: 'Enter a web address such as https://example.org/project.' };
  }
}
