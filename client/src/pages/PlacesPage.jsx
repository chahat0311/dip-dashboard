// Places: every state, and whether groups may travel there. Committee and Head mark a state (or one city in it)
// as not allowed for some dates, or allow it again. Reps see the same list read-only.
// Restrictions are checked automatically when an itinerary is submitted (S6.1 / S6.2).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { addRestriction, liftRestriction, listRestrictions } from '../api/groups.js';
import Submitted from '../components/ui/Submitted.jsx';
import { STATES, citiesFor } from '../itineraryHelpers.js';
import '../styles/groups.css';

const showDay = (d) => d.split('-').reverse().join('/');
const today = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);

function RestrictDialog({ state, onSave, onClose }) {
  const [form, setForm] = useState({ city: '', start_date: today(), end_date: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave({ state, city: form.city || null, start_date: form.start_date, end_date: form.end_date, reason: form.reason.trim() });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="overlay" role="presentation" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="restrict-title" onSubmit={save}>
        <h2 id="restrict-title">Mark {state} as not allowed</h2>
        <label>Where
          <select value={form.city} onChange={set('city')}>
            <option value="">The whole state</option>
            {citiesFor(state).map((c) => <option key={c} value={c}>Only {c}</option>)}
          </select>
        </label>
        <div className="two-cols">
          <label>From<input type="date" value={form.start_date} onChange={set('start_date')} required /></label>
          <label>Until<input type="date" value={form.end_date} min={form.start_date} onChange={set('end_date')} required /></label>
        </div>
        <label>Reason (reps will see this)
          <textarea rows={3} value={form.reason} onChange={set('reason')} placeholder="e.g. Flood warning, travel advisory" required />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="primary" disabled={busy || !form.end_date || !form.reason.trim()}>{busy ? 'Saving…' : 'Mark not allowed'}</button>
        </div>
      </form>
    </div>
  );
}

export default function PlacesPage({ user }) {
  const canEdit = ['committee', 'head'].includes(user.role);
  const [rules, setRules] = useState(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [search, setSearch] = useState('');
  const [onlyRestricted, setOnlyRestricted] = useState(false);
  const [editing, setEditing] = useState(null);

  const load = useCallback(() => listRestrictions().then(setRules).catch((e) => setError(e.message)), []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const rows = useMemo(() => STATES.map((state) => {
    const mine = (rules ?? []).filter((r) => r.state.toLowerCase() === state.toLowerCase());
    const status = mine.some((r) => !r.city) ? 'Not allowed' : mine.length ? 'Some places not allowed' : 'Allowed';
    return { state, status, rules: mine };
  }).filter((r) => r.state.toLowerCase().includes(search.toLowerCase()) && (!onlyRestricted || r.rules.length)), [rules, search, onlyRestricted]);

  async function save(body) {
    await addRestriction(body);
    setEditing(null);
    setDone(`${body.city || body.state} marked as not allowed. Itineraries going there will be flagged.`);
    await load();
  }
  async function lift(rule) {
    setError('');
    try {
      await liftRestriction(rule.id);
      setDone(`${rule.city || rule.state} is allowed again.`);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <section className="gp-page">
      <header>
        <h1>Places</h1>
        <p className="hint">
          Where groups may travel. Itineraries are checked against this list automatically when they are submitted.
          {canEdit ? ' Mark a state or a city as not allowed for some dates, or allow it again.' : ''}
        </p>
      </header>
      {done && <Submitted text={done} />}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="gp-toolbar">
        <input type="search" placeholder="Search states" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search states" />
        <label className="inline"><input type="checkbox" checked={onlyRestricted} onChange={(e) => setOnlyRestricted(e.target.checked)} /> Only show places that are not allowed</label>
      </div>

      <div className="dip-table-wrap">
        <table className="dip-table">
          <thead><tr><th>State</th><th>Status</th><th>Details</th>{canEdit && <th aria-label="Actions" />}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.state}>
                <td><strong>{r.state}</strong></td>
                <td><span className={`chip${r.rules.length ? ' bad' : ''}`}>{r.status}</span></td>
                <td>
                  {r.rules.length === 0 ? <span className="hint">No restrictions</span> : (
                    <ul className="gp-links">
                      {r.rules.map((c) => (
                        <li key={c.id}>
                          {c.city ? `${c.city}: ` : 'Whole state: '}{showDay(c.start_date)} to {showDay(c.end_date)} · {c.reason}
                          {canEdit && <> {' '}<button type="button" className="text-btn" onClick={() => lift(c)}>Allow again</button></>}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                {canEdit && <td><button type="button" onClick={() => setEditing(r.state)}>Mark not allowed</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && <RestrictDialog state={editing} onSave={save} onClose={() => setEditing(null)} />}
    </section>
  );
}
