// FILE: client/src/ItineraryPage.jsx  (feature: the rep's Itinerary page, route /rep/itinerary)
// Server calls:
//   api.js          GET /groups/:gid/itineraries, GET /itineraries/:id, POST /groups/:gid/itineraries
//                   (server/src/itineraryController.js; the auto-check is server/src/autoCheck.js)
//   api/groups.js   GET /groups/:id (edit request + latest committee comment), POST /itineraries/:id/edit-requests
// Child components: components/itinerary/StayEditor.jsx, DailyPlan.jsx, PdfReadButton.jsx, ui/ReasonDialog.jsx.
// Helpers (form <-> API conversion): itineraryHelpers.js.

// REP-03 Itinerary (S4.1 + S4.2) in three parts: Travel (legs), Stay (where the group sleeps) and the Daily plan.
// Travel and Stay are submitted together; status becomes Pending review and the auto-check results come back
// with a reason for each failure, naming the field. A failed check can be fixed and resubmitted straight away.
// Once the check passes it is locked (greyed out): the rep can add legs or stays at the end, or ask to edit it
// with a reason; when the committee allows it (status 'Changes requested') the form opens again.
// The daily plan is not checked or approved and is saved on its own (components/itinerary/DailyPlan.jsx).
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { getGroup, requestEdit } from './api/groups.js';
import DailyPlan from './components/itinerary/DailyPlan.jsx';
import PdfReadButton from './components/itinerary/PdfReadButton.jsx';
import StayEditor from './components/itinerary/StayEditor.jsx';
import ReasonDialog from './components/ui/ReasonDialog.jsx';
import Submitted from './components/ui/Submitted.jsx';
import {
  MODES, OTHER, STATES, citiesFor, RULE_LABELS, emptyLeg, emptyStay, failedCheckMap, fieldErrorMap, formatWhen, fromSaved,
  placeForStation, stateForCity, staysFromSaved, staysToPayload, toPayload,
} from './itineraryHelpers.js';

const STATUS_TONE = {
  'Pending review': 'pending', 'Changes requested': 'bad', Approved: 'good', Superseded: 'muted',
};

// Coloured label for the itinerary status.
function StatusChip({ status }) {
  return <span className={`chip ${STATUS_TONE[status] || 'muted'}`}>{status}</span>;
}

// Chrome's date-time box is only "valid" once every part is typed. If React controls it, it writes the old value
// back after each keystroke and wipes what the rep typed. So the box keeps its own text, and React only
// sets it when the stored value changes from outside (e.g. after loading a saved itinerary).
function DateTimeInput({ value, onChange, ...props }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && ref.current.value !== value && document.activeElement !== ref.current) ref.current.value = value;
  }, [value]);
  return <input ref={ref} type="datetime-local" defaultValue={value} onChange={(e) => onChange(e.target.value)} {...props} />;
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

// One travel leg in the form: from/to places, mode, train number and IST date-times, each with its error text.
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
          <DateTimeInput value={leg.depart_at} aria-invalid={Boolean(err('depart_at'))} onChange={(v) => onChange({ depart_at: v })} />
          <FieldError message={err('depart_at')} />
        </label>
        <label>
          Arrival (IST)
          <DateTimeInput value={leg.arrive_at} aria-invalid={Boolean(err('arrive_at'))} onChange={(v) => onChange({ arrive_at: v })} />
          <FieldError message={err('arrive_at')} />
        </label>
      </div>
    </section>
  );
}

// Shows the server's auto-check result: "Checking..." while the worker runs, then one line per rule.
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
        <p className="hint">The committee cannot approve it until these are fixed. Fix the fields marked in red and submit again.</p>
      )}
    </section>
  );
}

const TABS = [['travel', 'Travel'], ['stay', 'Stay'], ['daily', 'Daily plan']];
const filled = (fields) => Object.fromEntries(Object.entries(fields).filter(([, v]) => v));
// A leg or stay nobody has started yet (a new leg copies its "from" from the leg before, so that does not count).
const isBlankLeg = (l) => !l.to_state && !l.to_city && !l.to_station && !l.train_no && !l.depart_at && !l.arrive_at;
const isBlankStay = (s) => !s.name && !s.city && !s.check_in && !s.check_out;

// A leg read from a ticket PDF: stations, train and times from the PDF, and state and city worked out from
// the station names when they are cities we know (e.g. "PUNE JN" -> Pune, Maharashtra).
function legFromPdf(fields, previous) {
  const leg = { ...emptyLeg(previous), ...filled(fields) };
  const from = placeForStation(fields.from_station);
  const to = placeForStation(fields.to_station);
  if (from) Object.assign(leg, { from_state: from.state, from_city: from.city });
  if (to) Object.assign(leg, { to_state: to.state, to_city: to.city });
  return leg;
}

// Locked once the automatic check has passed (and while approved). A failed check can be fixed straight away.
const isLocked = (it) => Boolean(it) && (it.status === 'Approved' || (it.status === 'Pending review' && it.auto_check_status === 'Passed'));

// Page state: the saved version from the server (`current`), the form being edited (`legs`, `stays`),
// field errors, the message banner, the review info and which tab is open.
export default function ItineraryPage({ user, onExpired }) {
  const groupId = user.group.id;
  const [current, setCurrent] = useState(undefined); // undefined = loading, null = none yet
  const [legs, setLegs] = useState([emptyLeg()]);
  const [stays, setStays] = useState([]);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null); // { text, tone }
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [review, setReview] = useState({}); // { edit_request, latest_comment } from the group page API
  const [asking, setAsking] = useState(false);
  const [tab, setTab] = useState('travel');

  // Put a saved itinerary from the server into the form and mark the fields its failed checks point at.
  const showSaved = useCallback((detail) => {
    setCurrent(detail);
    if (!detail) return;
    setLegs(fromSaved(detail.legs));
    setStays(staysFromSaved(detail.stays));
    setErrors(failedCheckMap(detail.auto_checks));
  }, []);

  // Load the group's live version (if any) when the page opens.
  useEffect(() => {
    let cancelled = false;
    api.listItineraries(groupId)
      .then(({ items: versions }) => {
        const latest = versions.find((v) => v.status !== 'Superseded');
        return latest ? api.getItinerary(latest.id) : null;
      })
      .then((detail) => { if (!cancelled) showSaved(detail); })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) { onExpired(); return; }
        setLoadError(err.message);
        setCurrent(null);
      });
    return () => { cancelled = true; };
  }, [groupId, onExpired, showSaved]);

  // The open edit request and the committee's latest comment (re-read after anything changes).
  const itineraryId = current?.itinerary?.id;
  useEffect(() => {
    if (itineraryId) getGroup(groupId).then(setReview).catch(() => {});
  }, [groupId, itineraryId]);

  // Lock rules (same as the server): when locked, saved legs/stays are read-only and only new ones at the end count.
  const it = current?.itinerary;
  const locked = isLocked(it);
  const savedLegs = locked ? current.legs.length : 0;
  const savedStays = locked ? current.stays.length : 0;
  const adding = locked && (legs.length > savedLegs || stays.length > savedStays);
  const formErrors = Object.entries(errors).filter(([k]) => k.startsWith('0.'));
  const problems = (prefix) => Object.keys(errors).filter((k) => (prefix === 's' ? k.startsWith('s') : /^\d/.test(k) && !k.startsWith('0.'))).length;

  // W1: the check runs on the background worker, so look again every 2 s until it has a result.
  const checkingId = current?.itinerary?.auto_check_status === 'Running' ? current.itinerary.id : null;
  useEffect(() => {
    if (!checkingId) return undefined;
    const timer = setInterval(() => {
      api.getItinerary(checkingId).then((detail) => {
        if (detail.itinerary.auto_check_status === 'Running') return;
        setCurrent(detail);
        setErrors(failedCheckMap(detail.auto_checks));
        if (detail.itinerary.auto_check_status === 'Failed') {
          setMessage({ text: 'Submitted, but the automatic check found problems. Fix the fields marked in red and submit again.', tone: 'error' });
        }
      }).catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [checkingId]);

  // Small state updaters used by the form inputs and the "Read from PDF" buttons.
  const updateLeg = (i, patch) => setLegs((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const updateStay = (i, patch) => setStays((ss) => ss.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const addLeg = () => setLegs((ls) => [...ls, emptyLeg(ls.at(-1))]);
  const addStay = () => setStays((ss) => [...ss, emptyStay(legs.at(-1))]);
  // From a PDF: fill the last leg/stay if nobody has started it yet (never a locked one), otherwise add one.
  const legFromTicket = (fields) => setLegs((ls) => {
    const reuse = ls.length > savedLegs && isBlankLeg(ls.at(-1));
    const base = reuse ? ls.slice(0, -1) : ls;
    return [...base, legFromPdf(fields, base.at(-1))];
  });
  const stayFromBooking = (fields) => setStays((ss) => {
    const reuse = ss.length > savedStays && isBlankStay(ss.at(-1));
    const base = reuse ? ss.slice(0, -1) : ss;
    const stay = { ...emptyStay(legs.at(-1)), ...filled(fields) };
    if (fields.city) stay.state = stateForCity(fields.city) || stay.state;
    return [...base, stay];
  });

  // Submit Travel + Stay as a new version. 422 -> show the server's field errors in the form.
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    setErrors({});
    try {
      const detail = await api.submitItinerary(groupId, toPayload(legs), staysToPayload(stays));
      showSaved(detail);
      const check = detail.itinerary.auto_check_status;
      setMessage(check === 'Failed'
        ? { text: 'Submitted, but the automatic check found problems. Fix the fields marked in red and submit again.', tone: 'error' }
        : { text: `Version ${detail.itinerary.version} submitted for review.`, tone: 'success' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err.status === 401) { onExpired(); return; }
      if (err.status === 422) setErrors(fieldErrorMap(err.fields));
      setMessage({ text: err.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  // Locked itinerary: ask the committee for permission to edit (reason required), then reload the review info.
  async function sendEditRequest(reason) {
    await requestEdit(it.id, reason);
    setAsking(false);
    setMessage({ text: 'Edit request sent to the committee.', tone: 'success' });
    setReview(await getGroup(groupId));
  }

  if (current === undefined) return <p className="hint">Loading your itinerary…</p>;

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
          {it.status === 'Approved' && <p>Approved by the committee. Tickets can now be uploaded.</p>}
          {it.auto_check_status === 'Failed' && it.status !== 'Approved' && <p className="error">The automatic check found problems. Fix them below and submit again.</p>}
          {locked && it.status === 'Pending review' && <p className="hint">Waiting for the committee to review it.</p>}
        </section>
      ) : (
        <p className="hint">No itinerary yet. Add how you travel (Travel) and where you stay (Stay), then submit it for review. The day-by-day plan is saved separately.</p>
      )}

      {message && (message.tone === 'success' ? <Submitted text={message.text} /> : <p className="error" role="alert">{message.text}</p>)}

      <AutoCheckPanel checks={current?.auto_checks} status={it?.auto_check_status} />

      {it?.status === 'Changes requested' && review.latest_comment && (
        <section className="card">
          <h2>Committee comment</h2>
          <p>{review.latest_comment.body}</p>
          <p className="muted-text">{review.latest_comment.author}, {formatWhen(review.latest_comment.created_at)}</p>
        </section>
      )}

      <nav className="tabs" aria-label="Itinerary parts">
        {TABS.map(([key, label]) => {
          const n = key === 'daily' ? 0 : problems(key === 'stay' ? 's' : 'l');
          return (
            <button key={key} type="button" className={tab === key ? 'active' : ''} aria-pressed={tab === key} onClick={() => setTab(key)}>
              {label}{n > 0 && <span className="tab-badge">{n}</span>}
            </button>
          );
        })}
      </nav>

      {tab === 'daily' ? <DailyPlan groupId={groupId} /> : (
        <form onSubmit={submit} noValidate>
          {formErrors.map(([k, m]) => <p key={k} className="error">{m}</p>)}

          {tab === 'travel' && (
            <>
              <p className="hint">Each journey between two places is a leg. Add the mode, train or flight number, and departure and arrival times (India time).</p>
              {legs.map((leg, i) => {
                const frozen = i < savedLegs;
                return (
                  <fieldset key={i} disabled={frozen} className="plain-fieldset">
                    <LegEditor
                      leg={leg} seq={i + 1} errors={errors} canRemove={!frozen && legs.length > 1}
                      onChange={(patch) => updateLeg(i, patch)} onRemove={() => setLegs((ls) => ls.filter((_, j) => j !== i))}
                    />
                  </fieldset>
                );
              })}
              <div className="actions-left">
                <button type="button" onClick={addLeg}>{locked ? '+ Add another leg' : '+ Add leg'}</button>
                <PdfReadButton kind="travel" label="Fill a leg from a ticket PDF" onRead={(f) => {
                  legFromTicket(f);
                  setMessage({ text: 'Filled a leg from the ticket. Check it, fill in anything missing, then submit.', tone: 'success' });
                }} />
              </div>
            </>
          )}

          {tab === 'stay' && (
            <>
              <p className="hint">Where the group sleeps each night. Check-in should be the day you arrive and check-out the day you leave; the automatic check compares them with your travel.</p>
              {stays.length === 0 && <p className="hint">No stays added yet.</p>}
              {stays.map((st, i) => {
                const frozen = i < savedStays;
                return (
                  <fieldset key={i} disabled={frozen} className="plain-fieldset">
                    <StayEditor stay={st} seq={i + 1} errors={errors} canRemove={!frozen}
                      onChange={(patch) => updateStay(i, patch)} onRemove={() => setStays((ss) => ss.filter((_, j) => j !== i))} />
                  </fieldset>
                );
              })}
              <div className="actions-left">
                <button type="button" onClick={addStay}>{locked ? '+ Add another stay' : '+ Add stay'}</button>
                <PdfReadButton kind="stay" label="Fill a stay from a booking PDF" onRead={(f) => {
                  stayFromBooking(f);
                  setMessage({ text: 'Filled a stay from the booking. Check it, fill in anything missing, then submit.', tone: 'success' });
                }} />
              </div>
            </>
          )}

          {(!locked || adding) ? (
            <div className="form-actions">
              {adding ? <button type="button" onClick={() => showSaved(current)}>Cancel the new items</button> : <span />}
              <button type="submit" className="primary" disabled={busy}>
                {busy ? 'Submitting…' : !it ? 'Submit itinerary' : adding ? 'Submit the new legs and stays' : 'Submit revised itinerary'}
              </button>
            </div>
          ) : (
            <div className="form-actions">
              {review.edit_request
                ? <p className="hint">You asked to edit this on {formatWhen(review.edit_request.created_at)}. Waiting for the committee.</p>
                : <p className="hint">Locked: you can add legs or stays at the end. To change what is already here, ask the committee.</p>}
              {!review.edit_request && <button type="button" onClick={() => setAsking(true)}>Request to edit</button>}
            </div>
          )}
          {(!locked || adding) && (
            <p className="hint">
              After you submit, an automatic check looks at {Object.values(RULE_LABELS).join(', ').toLowerCase()}.
              {' '}Fields it flags are outlined in red, and you can fix them straight away.
              {locked && ' Adding to an approved itinerary sends it back to the committee for approval.'}
            </p>
          )}
        </form>
      )}

      {asking && (
        <ReasonDialog
          title="Request to edit your itinerary"
          hint="Tell the committee what you need to change and why."
          confirmLabel="Send request"
          onSubmit={sendEditRequest}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}
