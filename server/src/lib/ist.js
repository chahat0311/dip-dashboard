// India Standard Time helpers (UTC+5:30, no DST). A2 F3: dates dd/mm/yyyy, times 12-hour.
const IST_OFFSET_MS = 330 * 60 * 1000;

export const istDate = (d) => new Date(new Date(d).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10); // YYYY-MM-DD
export const istTime = (d) => new Date(new Date(d).getTime() + IST_OFFSET_MS).toISOString().slice(11, 16); // HH:mm (24h)

export function to12h(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return String(hhmm);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
}

export const toDdMmYyyy = (iso) => {
  const [y, m, d] = String(iso).split('-');
  return y && m && d ? `${d}/${m}/${y}` : String(iso);
};
