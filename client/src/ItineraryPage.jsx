// REP-03 Itinerary (S4.1 + S4.2): the rep fills in legs and submits; status becomes Pending review
// and the auto-check results come back with a reason for each failure, naming the field.
import { useEffect, useState } from 'react';
import { api } from './api.js';
import {
  MODES, OTHER, STATES, citiesFor, RULE_LABELS, emptyLeg, failedCheckMap, fieldErrorMap, formatWhen, fromSaved, toPayload,
} from './itineraryHelpers.js';

const STATUS_TONE = {
  'Pending review': 'pending', 'Changes requested': 'bad', Approved: 'good', Superseded: 'muted',
};

function StatusChip({ status }) {
  return <span className={`chip ${STATUS_TONE[status] || 'muted'}`}>{status}</span>;
}

function FieldError({ message }) {
  return message ? <span className="field-error">{message}</span> : null;
}

// State first, then city (A2 F9). "Other" lets the rep type a city that is not in the list.
function PlacePicker({ prefix, leg, seq, errors, onChange }) {
  const state = leg[`${prefix}_state`];
  const city = leg[`${prefix}_city`];
  const cities = citiesFor(state);
  const typed = city && !cities.includes(city);
  const [manual, setManual] = useState(typed);
  const err = (f) => errors[`${seq}.${prefix}_${f}`];

  return (
    <fieldset className="place">
      <legend>{prefix === 'from' ? 'From' : 'To'}</legend>
      <label>
        State
        <select
          value={state} aria-invalid={Boolean(err('state'))}
          onChange={(e) => { setManual(false); onChange({ [`${prefix}_state`]: e.target.value, [`${prefix}_city`]: '' }); }}
        >
          <option value="">Choose a state</option>
          {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <FieldError message={err('state')} />
      </label>
      <label>
        City
        {manual || typed ? (
          <input
            value={city} placeholder="Type the city" aria-invalid={Boolean(err('city'))}
            onChange={(e) => onChange({ [`${prefix}_city`]: e.target.value })}
          />
        ) : (
          <select
            value={city} disabled={!state} aria-invalid={Boolean(err('city'))}
            onChange={(e) => {
              if (e.target.value === OTHER) { setManual(true); onChange({ [`${prefix}_city`]: '' }); }
              else onChange({ [`${prefix}_city`]: e.target.value });
            }}
          >
            <option value="">{state ? 'Choose a city' : 'Choose a state first'}</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
            <option value={OTHER}>Other…</option>
          </select>
        )}
        <FieldError message={err('city')} />
      </label>
      <label>
        Station
        <input
          value={leg[`${prefix}_station`]} placeholder={leg.mode === 'train' ? 'e.g. Pune Jn' : 'Optional'}
          aria-invalid={Boolean(err('station'))}
          onChange={(e) => onChange({ [`${prefix}_station`]: e.target.value })}
        />
        <FieldError message={err('station')} />
      </label>
    </fieldset>
  );
}

function LegEditor({ leg, seq, errors, canRemove, onChange, onRemove }) {
  const err = (f) => errors[`${seq}.${f}`];
  return (
    <section className="leg">
      <header>
        <h3>Leg {seq}</h3>
        {canRemove && <button type="button" className="link" onClick={onRemove}>Remove leg</button>}
      </header>
      <div className="leg-places">
        <PlacePicker prefix="from" leg={leg} seq={seq} errors={errors} onChange={onChange} />
        <PlacePicker prefix="to" leg={leg} seq={seq} errors={errors} onChange={onChange} />
      </div>
      <div className="leg-travel">
        <label>
          Mode
          <select value={leg.mode} onChange={(e) => onChange({ mode: e.target.value })}>
            {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
        {leg.mode === 'train' && (
          <label>
            Train number
            <input
              value={leg.train_no} inputMode="numeric" placeholder="12991" aria-invalid={Boolean(err('train_no'))}
              onChange={(e) => onChange({ train_no: e.target.value })}
            />
            <FieldError message={err('train_no')} />
          </label>
        )}
        <label>
          Departure (IST)
          <input
            type="datetime-local" value={leg.depart_at} aria-invalid={Boolean(err('depart_at'))}
            onChange={(e) => onChange({ depart_at: e.target.value })}
          />
          <FieldError message={err('depart_at')} />
        </label>
        <label>
          Arrival (IST)
          <input
            type="datetime-local" value={leg.arrive_at} aria-invalid={Boolean(err('arrive_at'))}
            onChange={(e) => onChange({ arrive_at: e.target.value })}
          />
          <FieldError message={err('arrive_at')} />
        </label>
      </div>
    </section>
  );
}

function AutoCheckPanel({ checks, status }) {
  if (status === 'Running') {
    return <section className="card" aria-live="polite"><h2>Checking your itinerary…</h2></section>;
  }
  if (!checks?.length) return null;
  const failed = checks.filter((c) => !c.passed);
  return (
    <section className={`card ${status === 'Passed' ? 'good' : 'bad'}`} aria-live="polite">
      <h2>Automated check: {status === 'Passed' ? 'passed' : `${failed.length} problem${failed.length === 1 ? '' : 's'}`}</h2>
      <ul className="checks">
        {checks.map((c, i) => (
          <li key={i} className={c.passed ? 'pass' : 'fail'}>
            <span className="mark" aria-hidden="true">{c.passed ? '✓' : '✕'}</span>
            <span><strong>{RULE_LABELS[c.rule] || c.rule}</strong>: {c.reason}</span>
          </li>
        ))}
      </ul>
      {status !== 'Passed' && (
        <p className="hint">Your itinerary is with the committee, but it cannot be approved until these are fixed. Submit a revised version below.</p>
      )}
    </section>
  );
}

function LegSummary({ legs }) {
  return (
    <table className="legs-table">
      <thead><tr><th>#</th><th>From</th><th>To</th><th>Mode</th><th>Departs</th><th>Arrives</th></tr></thead>
      <tbody>
        {legs.map((l) => (
          <tr key={l.seq}>
            <td>{l.seq}</td>
            <td>{l.from_city}{l.from_station ? ` (${l.from_station})` : ''}</td>
            <td>{l.to_city}{l.to_station ? ` (${l.to_station})` : ''}</td>
            <td>{l.mode}{l.train_no ? ` ${l.train_no}` : ''}</td>
            <td>{formatWhen(l.depart_at)}</td>
            <td>{formatWhen(l.arrive_at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function ItineraryPage({ user, onExpired }) {
  const groupId = user.group.id;
  const [current, setCurrent] = useState(undefined); // undefined = loading, null = none yet
  const [legs, setLegs] = useState([emptyLeg()]);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null); // { text, tone }
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Load the group's live version (if any) when the page opens.
  useEffect(() => {
    let cancelled = false;
    api.listItineraries(groupId)
      .then(({ items: versions }) => {
        const latest = versions.find((v) => v.status !== 'Superseded');
        return latest ? api.getItinerary(latest.id) : null;
      })
      .then((detail) => {
        if (cancelled) return;
        setCurrent(detail);
        if (detail) {
          setLegs(fromSaved(detail.legs));
          setErrors(failedCheckMap(detail.auto_checks));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) { onExpired(); return; }
        setLoadError(err.message);
        setCurrent(null);
      });
    return () => { cancelled = true; };
  }, [groupId, onExpired]);

  // W1: the check runs on the background worker, so look again every 2 s until it has a result.
  const checkingId = current?.itinerary?.auto_check_status === 'Running' ? current.itinerary.id : null;
  useEffect(() => {
    if (!checkingId) return undefined;
    const timer = setInterval(() => {
      api.getItinerary(checkingId).then((detail) => {
        if (detail.itinerary.auto_check_status === 'Running') return;
        setCurrent(detail);
        setErrors(failedCheckMap(detail.auto_checks));
      }).catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [checkingId]);

  const updateLeg = (i, patch) => setLegs((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const addLeg = () => setLegs((ls) => [...ls, emptyLeg(ls.at(-1))]);
  const removeLeg = (i) => setLegs((ls) => ls.filter((_, j) => j !== i));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    setErrors({});
    try {
      const detail = await api.submitItinerary(groupId, toPayload(legs));
      setCurrent(detail);
      setLegs(fromSaved(detail.legs));
      setErrors(failedCheckMap(detail.auto_checks));
      setMessage({ text: `Version ${detail.itinerary.version} submitted. Status: Pending review.`, tone: 'success' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err.status === 401) { onExpired(); return; }
      if (err.status === 422) setErrors(fieldErrorMap(err.fields));
      setMessage({ text: err.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  if (current === undefined) return <p className="hint">Loading your itinerary…</p>;

  const it = current?.itinerary;
  const approved = it?.status === 'Approved';
  const formErrors = Object.entries(errors).filter(([k]) => k.startsWith('0.'));

  return (
    <div className="itinerary">
      <h1>Itinerary</h1>
      {loadError && <p className="error" role="alert">{loadError}</p>}

      {it ? (
        <section className="card status-card">
          <p>
            Version {it.version} <StatusChip status={it.status} />
            <span className="muted-text"> submitted {formatWhen(it.submitted_at)}</span>
          </p>
          {approved && <p>Approved by the committee. Tickets can now be uploaded.</p>}
        </section>
      ) : (
        <p className="hint">No itinerary submitted yet. Add each leg of the trip, then submit it for review.</p>
      )}

      {message && <p className={message.tone} role="status">{message.text}</p>}

      <AutoCheckPanel checks={current?.auto_checks} status={it?.auto_check_status} />

      {approved ? (
        <LegSummary legs={current.legs} />
      ) : (
        <form onSubmit={submit} noValidate>
          <h2>{it ? 'Submit a revised version' : 'New itinerary'}</h2>
          {formErrors.map(([k, m]) => <p key={k} className="error">{m}</p>)}
          {legs.map((leg, i) => (
            <LegEditor
              key={i} leg={leg} seq={i + 1} errors={errors} canRemove={legs.length > 1}
              onChange={(patch) => updateLeg(i, patch)} onRemove={() => removeLeg(i)}
            />
          ))}
          <div className="form-actions">
            <button type="button" onClick={addLeg}>+ Add leg</button>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Submitting…' : it ? 'Submit revised itinerary' : 'Submit itinerary'}
            </button>
          </div>
          <p className="hint">
            Times are India time. After you submit, an automatic check looks at {Object.values(RULE_LABELS).join(', ').toLowerCase()}.
            {' '}Fields it flags are outlined in red.
          </p>
        </form>
      )}
    </div>
  );
}
