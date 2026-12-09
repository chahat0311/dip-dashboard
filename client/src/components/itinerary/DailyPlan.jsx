// FILE: client/src/components/itinerary/DailyPlan.jsx  (Daily plan tab of ItineraryPage.jsx; read-only on GroupDetailPage.jsx)
// Server: GET and PUT /groups/:gid/daily-plan (server/src/controllers/dailyPlan.js). PUT replaces the whole plan.

// Itinerary part 3: the day-by-day plan. Each day has a date and a title; each task has a time, what it is,
// where, a map link and how the group gets there. Not checked or approved: the rep saves it whenever it changes.
// readOnly shows the same plan to the committee and head.
import { useCallback, useEffect, useState } from 'react';
import { getDailyPlan, saveDailyPlan } from '../../api/groups.js';
import { dayLabel } from '../../itineraryHelpers.js';
import Submitted from '../ui/Submitted.jsx';
import PdfReadButton from './PdfReadButton.jsx';

const MODES = [['', 'How you get there'], ['walk', 'Walk'], ['auto', 'Auto'], ['bus', 'Bus'], ['train', 'Train'],
  ['metro', 'Metro'], ['cab', 'Cab'], ['boat', 'Boat'], ['flight', 'Flight'], ['other', 'Other']];
const emptyTask = () => ({ time: '', title: '', place: '', location_link: '', transport_mode: '' });
const nextDay = (d) => (d ? new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : '');
const clean = (v) => (v ?? '');

export default function DailyPlan({ groupId, readOnly = false }) {
  const [days, setDays] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => getDailyPlan(groupId)
    .then((d) => setDays(d.days.map((day) => ({ ...day, title: clean(day.title), tasks: day.tasks.map((t) => ({ ...emptyTask(), ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, clean(v)])) })) }))))
    .catch((e) => setError(e.message)), [groupId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  // Edit helpers: change one day, change one task inside a day, add the next calendar day.
  const setDay = (i, patch) => setDays((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const setTask = (i, k, patch) => setDay(i, { tasks: days[i].tasks.map((t, j) => (j === k ? { ...t, ...patch } : t)) });
  const addDay = () => setDays((ds) => [...ds, { date: nextDay(ds.at(-1)?.date), title: '', tasks: [emptyTask()] }]);

  // Merge days read from a PDF (PdfReadButton, kind "daily") into the plan.
  function fromPdf({ days: read }) {
    const add = read.filter((d) => d.tasks.length || d.date).map((d) => ({
      date: d.date || '', title: d.title || '',
      tasks: d.tasks.map((t) => ({ ...emptyTask(), ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, clean(v)])) })),
    }));
    setDays((ds) => [...ds, ...add]);
    setSaved(add.length ? `Added ${add.length} day${add.length > 1 ? 's' : ''} from the PDF. Check them, then save.` : '');
    if (!add.length) setError('No days found in that PDF. Lines like "Day 1 - 12 Jan 2027" start a day.');
  }

  async function save() {
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const payload = days.map((d) => ({ ...d, tasks: d.tasks.filter((t) => t.title.trim()) }));
      const result = await saveDailyPlan(groupId, payload);
      setDays(result.days.map((day) => ({ ...day, title: clean(day.title), tasks: day.tasks.map((t) => ({ ...emptyTask(), ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, clean(v)])) })) })));
      setSaved('Daily plan saved.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!days) return error ? <p className="error">{error}</p> : <p className="hint">Loading the daily plan…</p>;
  if (readOnly) {
    return days.length === 0 ? <p className="hint">No daily plan yet.</p> : (
      <div className="plan-days">
        {days.map((d, i) => (
          <article key={d.date} className="plan-day">
            <h4>Day {i + 1} · {dayLabel(d.date)}{d.title && ` · ${d.title}`}</h4>
            <ul className="gp-list">
              {d.tasks.map((t, k) => (
                <li key={k}>
                  {t.time && <strong>{t.time} </strong>}{t.title}{t.place && ` · ${t.place}`}
                  {t.transport_mode && ` · by ${t.transport_mode}`}
                  {t.location_link && <> · <a href={t.location_link} target="_blank" rel="noreferrer">map</a></>}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    );
  }

  return (
    <div className="itinerary">
      <p className="hint">Plan each day: what you will do, where, and how you get there. This is for your group and the committee to see; it is not checked or approved, so keep it up to date.</p>
      {days.map((d, i) => (
        <section key={i} className="leg">
          <header>
            <h3>Day {i + 1}{d.date && ` · ${dayLabel(d.date)}`}</h3>
            <button type="button" className="link" onClick={() => setDays((ds) => ds.filter((_, j) => j !== i))}>Remove day</button>
          </header>
          <div className="plan-day-head">
            <label>Date<input type="date" value={d.date} onChange={(e) => setDay(i, { date: e.target.value })} /></label>
            <label>Title for the day<input value={d.title} placeholder="e.g. Old city walk and interviews" onChange={(e) => setDay(i, { title: e.target.value })} /></label>
          </div>
          {d.tasks.map((t, k) => (
            <div key={k} className="plan-task">
              <label>Time<input type="time" value={t.time} onChange={(e) => setTask(i, k, { time: e.target.value })} /></label>
              <label>Task<input value={t.title} placeholder="e.g. Interview at the stepwell" onChange={(e) => setTask(i, k, { title: e.target.value })} /></label>
              <label>Place<input value={t.place} placeholder="e.g. Panna Meena ka Kund" onChange={(e) => setTask(i, k, { place: e.target.value })} /></label>
              <label>Location link<input type="url" value={t.location_link} placeholder="https://maps.google.com/…" onChange={(e) => setTask(i, k, { location_link: e.target.value })} /></label>
              <label>Getting there
                <select value={t.transport_mode} onChange={(e) => setTask(i, k, { transport_mode: e.target.value })}>
                  {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <button type="button" className="link" aria-label={`Remove task ${k + 1}`} onClick={() => setDay(i, { tasks: d.tasks.filter((_, j) => j !== k) })}>✕</button>
            </div>
          ))}
          <button type="button" onClick={() => setDay(i, { tasks: [...d.tasks, emptyTask()] })}>+ Add task</button>
        </section>
      ))}
      {saved && <Submitted text={saved} />}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        <span className="actions-left">
          <button type="button" onClick={addDay}>+ Add day</button>
          <PdfReadButton kind="daily" label="Read days from a PDF" onRead={fromPdf} />
        </span>
        <button type="button" className="primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save daily plan'}</button>
      </div>
    </div>
  );
}
