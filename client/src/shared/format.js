// Date and time display, always in India time (IST). A2 F3: dates dd/mm/yyyy, times 12-hour.
// The server sends ISO timestamps, YYYY-MM-DD days and 24-hour HH:mm times.
export const formatDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso ?? '');
};

export const formatTime = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '');
  if (!m) return hhmm ?? '';
  const h = Number(m[1]);
  return `${String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0')}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
};

const IST = { timeZone: 'Asia/Kolkata' };
export const formatDateTimeIST = (value) => {
  if (!value) return '';
  const d = new Date(value);
  const date = new Intl.DateTimeFormat('en-GB', { ...IST, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat('en-IN', { ...IST, hour: '2-digit', minute: '2-digit', hour12: true }).format(d).toUpperCase();
  return `${date}, ${time}`;
};

/** Today's date in India as YYYY-MM-DD (for "today's plan", default dates, and so on). */
export const todayIST = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);

/** "4:11 pm" in India time, for photo strips. */
export const timeIST = (iso) => new Date(iso).toLocaleTimeString('en-IN', { ...IST, hour: 'numeric', minute: '2-digit' });

/** "Tue, 12 Jan 2027" for a YYYY-MM-DD day. */
export const dayLabel = (day) => (day
  ? new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  : '');
