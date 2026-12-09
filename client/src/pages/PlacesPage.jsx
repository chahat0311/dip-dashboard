// FILE: client/src/pages/PlacesPage.jsx  (route /places, every role; committee/head can edit)
// Server: /api/v1/constraints routes in server/src/controllers/constraints.js (via api/groups.js).
// Saving a restriction makes the server re-check every live itinerary (services/constraintImpact.js).

// Places: every state, and whether groups may travel there. Committee and Head mark a state (or one city in it)
// as not allowed for some dates, edit it, or allow it again. Reps see the same list read-only.
// Restrictions are checked automatically when an itinerary is submitted (S6.1 / S6.2).
// "History" shows a restriction's change log and the itineraries it affects; past restrictions stay listed.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { addRestriction, editRestriction, liftRestriction, listRestrictions, restrictionImpacts, restrictionLog } from '../api/groups.js';
import Submitted from '../components/ui/Submitted.jsx';
import { STATES, citiesFor } from '../itineraryHelpers.js';
import { formatDate, formatDateTimeIST } from '../lib/format.js';
import '../styles/groups.css';

const todayIST = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);


// Add a restriction for `state`, or edit `rule` when one is given.
function RestrictDialog({ state, rule, onSave, onClose }) {
  const [form, setForm] = useState(rule
    ? { city: rule.city || '', start_date: rule.start_date, end_date: rule.end_date, reason: rule.reason }
    : { city: '', start_date: todayIST(), end_date: '', reason: '' });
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
        <h2 id="restrict-title">{rule ? `Edit restriction in ${state}` : `Mark ${state} as not allowed`}</h2>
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
          <button type="submit" className="primary" disabled={busy || !form.end_date || !form.reason.trim()}>{busy ? 'Saving…' : rule ? 'Save changes' : 'Mark not allowed'}</button>
        </div>
      </form>
    </div>
  );
}

const ACTION_LABELS = { created: 'Created', edited: 'Edited', withdrawn: 'Allowed again' };
const FIELD_NAMES = { state: 'State', city: 'City', start_date: 'From', end_date: 'Until', reason: 'Reason' };

// One log entry's changes in words, e.g. "Until: 2027-01-10 → 2027-01-15".
function describeChanges(entry) {
  if (entry.action === 'withdrawn') return entry.note || '';
  const order = Object.keys(FIELD_NAMES);
  return Object.entries(entry.changes || {})
    .filter(([, value]) => value !== null && value !== '')
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([field, value]) => `${FIELD_NAMES[field] || field}: ${Array.isArray(value) ? `${value[0] ?? '–'} → ${value[1] ?? '–'}` : value ?? '–'}`)
    .join(' · ');
}

// Change log (who changed what, when) and the itineraries the restriction affects (S6.2).
function HistoryDialog({ rule, onClose }) {
  const [log, setLog] = useState(null);
  const [impacts, setImpacts] = useState(null);
  const [error, setError] = useState('');
  // Load the change log and the affected itineraries together when the dialog opens.
  useEffect(() => {
    Promise.all([restrictionLog(rule.id), restrictionImpacts(rule.id)])
      .then(([l, i]) => { setLog(l); setImpacts(i); })
      .catch((e) => setError(e.message));
  }, [rule.id]);

  return (
    <div className="overlay" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="history-title">
        <h2 id="history-title">{rule.city ? `${rule.city}, ${rule.state}` : rule.state}: history</h2>
        {error && <p className="error">{error}</p>}
        <h3>Affected itineraries</h3>
        {impacts === null ? <p className="hint">Loading…</p> : impacts.length === 0 ? <p className="hint">No submitted itinerary goes there on these dates.</p> : (
          <ul className="gp-links">
            {impacts.map((i) => (
              <li key={i.itinerary_id}>
                <strong>{i.group_code}</strong> ({i.status}): {i.reason}
                {' '}<span className={`chip${i.active ? ' bad' : ''}`}>{i.active ? 'Affected' : 'Cleared'}</span>
                {i.notified_at && <span className="hint"> · rep told {formatDateTimeIST(i.notified_at)}</span>}
              </li>
            ))}
          </ul>
        )}
        <h3>Change log</h3>
        {log === null ? <p className="hint">Loading…</p> : (
          <ul className="gp-links">
            {log.map((entry) => (
              <li key={entry.id}>
                <strong>{ACTION_LABELS[entry.action] || entry.action}</strong> by {entry.changed_by_name || 'someone'}, {formatDateTimeIST(entry.created_at)}
                {describeChanges(entry) && <div className="hint">{describeChanges(entry)}</div>}
              </li>
            ))}
          </ul>
        )}
        <div className="dialog-actions"><button type="button" onClick={onClose}>Close</button></div>
      </div>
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
  const [editing, setEditing] = useState(null);   // { state, rule? } while the add/edit dialog is open
  const [history, setHistory] = useState(null);   // the rule whose history is open

  // Staff load past (withdrawn) restrictions too, for their history; reps only ever get active ones.
  const load = useCallback(() => listRestrictions(canEdit).then(setRules).catch((e) => setError(e.message)), [canEdit]);
  const active = useMemo(() => (rules ?? []).filter((r) => r.status === 'active'), [rules]);
  const past = useMemo(() => (rules ?? []).filter((r) => r.status !== 'active'), [rules]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  // One row per state, with its active restrictions, filtered by the search box / "only restricted" toggle.
  const rows = useMemo(() => STATES.map((state) => {
    const mine = active.filter((r) => r.state.toLowerCase() === state.toLowerCase());
    const status = mine.some((r) => !r.city) ? 'Not allowed' : mine.length ? 'Some places not allowed' : 'Allowed';
    return { state, status, rules: mine };
  }).filter((r) => r.state.toLowerCase().includes(search.toLowerCase()) && (!onlyRestricted || r.rules.length)), [active, search, onlyRestricted]);

  // Add or edit, then reload the list.
  async function save(body) {
    if (editing.rule) await editRestriction(editing.rule.id, body);
    else await addRestriction(body);
    setDone(editing.rule
      ? `Restriction on ${body.city || body.state} updated. Affected itineraries were checked again.`
      : `${body.city || body.state} marked as not allowed. Itineraries going there will be flagged.`);
    setEditing(null);
    await load();
  }
  // "Allow again" = withdraw the restriction on the server.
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
          {canEdit ? ' Mark a state or a city as not allowed for some dates, edit it, see its history, or allow it again.' : ''}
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
                          {c.city ? `${c.city}: ` : 'Whole state: '}{formatDate(c.start_date)} to {formatDate(c.end_date)} · {c.reason}
                          {canEdit && <>
                            {' '}<button type="button" className="text-btn" onClick={() => setEditing({ state: r.state, rule: c })}>Edit</button>
                            {' '}<button type="button" className="text-btn" onClick={() => setHistory(c)}>History</button>
                            {' '}<button type="button" className="text-btn" onClick={() => lift(c)}>Allow again</button>
                          </>}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                {canEdit && <td><button type="button" onClick={() => setEditing({ state: r.state })}>Mark not allowed</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canEdit && past.length > 0 && (
        <details className="card">
          <summary>Past restrictions ({past.length})</summary>
          <ul className="gp-links">
            {past.map((c) => (
              <li key={c.id}>
                {c.city ? `${c.city}, ` : ''}{c.state}: {formatDate(c.start_date)} to {formatDate(c.end_date)} · {c.reason}
                {' '}<button type="button" className="text-btn" onClick={() => setHistory(c)}>History</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {editing && <RestrictDialog state={editing.state} rule={editing.rule} onSave={save} onClose={() => setEditing(null)} />}
      {history && <HistoryDialog rule={history} onClose={() => setHistory(null)} />}
    </section>
  );
}
