// India Standard Time helpers (UTC+05:30, no daylight saving). A2 F3: dates dd/mm/yyyy, times 12-hour.
const IST_OFFSET_MS = 330 * 60 * 1000;
const shifted = (d) => new Date(new Date(d).getTime() + IST_OFFSET_MS).toISOString();

export const istDate = (d) => shifted(d).slice(0, 10);   // YYYY-MM-DD
export const istTime = (d) => shifted(d).slice(11, 16);  // HH:mm (24 h)
export const todayIST = (now = new Date()) => istDate(now);

export function to12h(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return String(hhmm);
  return `${String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
