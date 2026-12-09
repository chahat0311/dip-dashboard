// FILE: server/src/lib/ist.js
// What it does: pure date/time helpers that format server timestamps in India Standard Time.
// Used by: notifications, manifest export, tracking and other places that build human-readable text.

// India Standard Time helpers (UTC+5:30, no DST). A2 F3: dates dd/mm/yyyy, times 12-hour.
const IST_OFFSET_MS = 330 * 60 * 1000;

// Shift the UTC timestamp by +5:30, then cut the date or time part out of the ISO string.
export const istDate = (d) => new Date(new Date(d).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10); // YYYY-MM-DD
export const istTime = (d) => new Date(new Date(d).getTime() + IST_OFFSET_MS).toISOString().slice(11, 16); // HH:mm (24h)

// "14:05" -> "02:05 PM". Anything that is not HH:mm is returned unchanged.
export function to12h(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return String(hhmm);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
}

// "2026-12-09" -> "09/12/2026".
export const toDdMmYyyy = (iso) => {
  const [y, m, d] = String(iso).split('-');
  return y && m && d ? `${d}/${m}/${y}` : String(iso);
};
