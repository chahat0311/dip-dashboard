// FILE: client/src/components/geotag/TripModeSwitch.jsx  (shown on the staff Home page)
// Server: GET /trip-mode and PUT /trip-mode (head only), in server/src/controllers/geotags.js.
// Turning it on also notifies every rep (done on the server).

// Head's switch for trip mode. While it is on, every rep is asked for 3 geotagged photos a day and can check in.
// Committee members see the same card without the button.
import { useCallback, useEffect, useState } from 'react';
import { getTripMode, setTripMode } from '../../api/groups.js';
import Submitted from '../ui/Submitted.jsx';

export default function TripModeSwitch({ canChange, onChange }) {
  const [trip, setTrip] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => getTripMode().then(setTrip).catch((e) => setError(e.message)), []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  async function toggle() {
    const on = !trip.on;
    if (!window.confirm(on
      ? `Turn on trip mode? Every group rep will be asked for ${trip.geotags_per_day} geotagged photos a day.`
      : 'Turn off trip mode? Reps will stop posting geotags and check-ins.')) return;
    setBusy(true);
    setError('');
    try {
      setTrip(await setTripMode(on));
      onChange?.();
      setDone(on ? 'Trip mode is on. Reps have been notified.' : 'Trip mode is off.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!trip) return null;
  return (
    <article className={`gp-box trip-switch${trip.on ? ' is-on' : ''}`}>
      <div className="gp-box-head">
        <div>
          <h3>Trip mode: {trip.on ? 'On' : 'Off'}</h3>
          <p className="hint">
            {trip.on
              ? `Groups are travelling: reps post check-ins and ${trip.geotags_per_day} geotagged photos a day.`
              : 'Turn this on when groups start travelling. Reps can then check in and post geotags.'}
          </p>
        </div>
        {canChange && <button type="button" className={trip.on ? '' : 'primary'} onClick={toggle} disabled={busy}>{trip.on ? 'Turn off trip mode' : 'Turn on trip mode'}</button>}
      </div>
      {done && <Submitted text={done} />}
      {error && <p className="error">{error}</p>}
    </article>
  );
}
