// FILE: client/src/components/itinerary/StayEditor.jsx  (Stay tab of ItineraryPage.jsx)
// No server calls: it edits one stay in the parent's state; the parent submits it with the itinerary.

// One place the group stays: hotel / hostel name, where it is, a map link, and check-in / check-out days.
// Errors are keyed "s<seq>.<field>" (from the server's validation or the auto-check).
import { STATES, citiesFor } from '../../itineraryHelpers.js';

export default function StayEditor({ stay, seq, errors, canRemove, onChange, onRemove }) {
  const err = (f) => errors[`s${seq}.${f}`];
  // Shared props for an input bound to one stay field, with its error state.
  const field = (f) => ({
    value: stay[f], 'aria-invalid': Boolean(err(f)), onChange: (e) => onChange({ [f]: e.target.value }),
  });
  const errText = (f) => (err(f) ? <span className="field-error">{err(f)}</span> : null);

  return (
    <section className="leg">
      <header>
        <h3>Stay {seq}</h3>
        {canRemove && <button type="button" className="link" onClick={onRemove}>Remove stay</button>}
      </header>
      <div className="stay-grid">
        <label className="span-2">Where you are staying
          <input {...field('name')} placeholder="e.g. Zostel Jaipur, Hotel Pearl Palace" />
          {errText('name')}
        </label>
        <label>State
          <select {...field('state')} onChange={(e) => onChange({ state: e.target.value, city: '' })}>
            <option value="">Choose a state</option>
            {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {errText('state')}
        </label>
        <label>City
          <input {...field('city')} list={`stay-cities-${seq}`} placeholder="e.g. Jaipur" />
          <datalist id={`stay-cities-${seq}`}>{citiesFor(stay.state).map((c) => <option key={c} value={c} />)}</datalist>
          {errText('city')}
        </label>
        <label className="span-2">Address
          <input {...field('address')} placeholder="Street, area, landmark" />
          {errText('address')}
        </label>
        <label className="span-2">Location link
          <input {...field('location_link')} type="url" placeholder="https://maps.google.com/…" />
          {errText('location_link')}
        </label>
        <label>Check-in
          <input {...field('check_in')} type="date" />
          {errText('check_in')}
        </label>
        <label>Check-out
          <input {...field('check_out')} type="date" min={stay.check_in || undefined} />
          {errText('check_out')}
        </label>
      </div>
    </section>
  );
}
