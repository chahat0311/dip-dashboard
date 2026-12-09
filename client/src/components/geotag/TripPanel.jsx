// FILE: client/src/components/geotag/TripPanel.jsx  (shown on the rep Home page)
// Server calls (api/groups.js): GET /trip-mode, GET+POST /groups/:gid/geotags (controllers/geotags.js),
// POST /groups/:gid/checkins and POST /groups/:gid/delays (controllers/tracking.js).
// Uses: GeotagCamera.jsx (camera), stamp.js (stamping), exifr library (GPS/time from an uploaded photo).

// Rep's "During the trip" panel (US1). Only while the Head has trip mode on:
//   - 3 geotagged photos a day: take one with the camera (coordinates and time stamped on it) or upload one
//     (its own GPS and time are read from the photo when it has them, otherwise the phone's location now);
//   - a check-in (where the group is now, and what kind of stop it is);
//   - a delay report in minutes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getTripMode, listGeotags, postCheckin, postDelay, uploadGeotag } from '../../api/groups.js';
import Submitted from '../ui/Submitted.jsx';
import GeotagCamera from './GeotagCamera.jsx';
import { currentPosition, stampToJpeg } from './stamp.js';

const KINDS = ['Departure', 'Connection', 'Arrival', 'Scheduled'];
const time = (iso) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });

// EXIF times have no time zone; phones in India write local time, so read them as IST.
function exifTime(value) {
  if (!(value instanceof Date)) return null;
  const p = (n) => String(n).padStart(2, '0');
  return new Date(`${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())}T${p(value.getHours())}:${p(value.getMinutes())}:${p(value.getSeconds())}+05:30`);
}

export default function TripPanel({ group, onChange }) {
  const [trip, setTrip] = useState(null);
  const [tags, setTags] = useState([]);
  const [camera, setCamera] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checkin, setCheckin] = useState({ kind: 'Scheduled', place: '' });
  const [delay, setDelay] = useState({ minutes: '', note: '' });
  const file = useRef(null);
  const label = `${group.code} · ${group.title}`;

  // Read trip mode; when it is on, also load today's geotags so "n of 3" can be shown.
  const load = useCallback(async () => {
    const mode = await getTripMode();
    setTrip(mode);
    if (mode.on) setTags((await listGeotags(group.id)).items);
  }, [group.id]);
  useEffect(() => { void Promise.resolve().then(load).catch((e) => setError(e.message)); }, [load]);

  // Shared wrapper for every action: busy flag, success message, error message, reload.
  async function run(action, message) {
    setBusy(true);
    setError('');
    setDone('');
    try {
      await action();
      setDone(message);
      await load();
      onChange?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  // Photo from the camera: upload it.
  const sendPhoto = async (blob, info) => {
    await uploadGeotag(group.id, blob, info);
    setCamera(false);
    setDone('Geotag uploaded.');
    await load();
    onChange?.();
  };

  // "Upload a photo": use the photo's own GPS and time if it has them, then stamp it like a camera geotag.
  const uploadPhoto = (picked) => run(async () => {
    const { default: exifr } = await import('exifr'); // loaded only when a photo is uploaded
    const meta = await exifr.parse(picked, { gps: true, pick: ['DateTimeOriginal', 'latitude', 'longitude'] }).catch(() => null);
    const fromPhoto = Number.isFinite(meta?.latitude) && Number.isFinite(meta?.longitude);
    const pos = fromPhoto ? { lat: meta.latitude, lon: meta.longitude, accuracy: null } : await currentPosition();
    const when = (exifTime(meta?.DateTimeOriginal) ?? new Date()).toISOString();
    const img = await createImageBitmap(picked);
    const blob = await stampToJpeg(img, img.width, img.height, { ...pos, when, label });
    await uploadGeotag(group.id, blob, { ...pos, takenAt: when });
    if (!fromPhoto) setError('That photo had no location saved in it, so your phone\'s location now was used.');
  }, 'Photo uploaded as a geotag.');

  // Check-in: take the phone's current position and post it with the chosen kind of stop.
  const sendCheckin = (e) => {
    e.preventDefault();
    run(async () => {
      const pos = await currentPosition();
      await postCheckin(group.id, { kind: checkin.kind, lat: pos.lat, lon: pos.lon, place_label: checkin.place || undefined });
      setCheckin({ kind: 'Scheduled', place: '' });
    }, 'Checked in. The committee can see where you are.');
  };

  const sendDelay = (e) => {
    e.preventDefault();
    run(async () => {
      await postDelay(group.id, { minutes: Number(delay.minutes), note: delay.note || undefined });
      setDelay({ minutes: '', note: '' });
    }, 'Delay reported to the committee.');
  };

  if (!trip) return null;
  if (!trip.on) {
    return <p className="hint trip-off">Check-ins and geotags open when the Head of DIP turns on trip mode.</p>;
  }
  const left = Math.max(0, trip.geotags_per_day - tags.length);

  return (
    <section className="trip-panel">
      <h3>During the trip</h3>
      {done && <Submitted text={done} />}
      {error && <p className="warn" role="alert">{error}</p>}
      <div className="home-grid">
        <article className={`gp-box${left ? ' attn-box' : ''}`}>
          <h3>Today&apos;s geotags: {tags.length} of {trip.geotags_per_day}</h3>
          <p className="hint">{left ? `${left} more to go today. Each photo is stamped with where and when it was taken.` : 'All done for today.'}</p>
          <div className="geotag-strip">
            {tags.map((t) => (
              <a key={t.id} href={t.photo_url} target="_blank" rel="noreferrer" title={`${time(t.taken_at)} · ${t.latitude.toFixed(4)}, ${t.longitude.toFixed(4)}`}>
                <img src={t.photo_url} alt={`Geotag at ${time(t.taken_at)}`} />
                <span>{time(t.taken_at)}</span>
              </a>
            ))}
          </div>
          <div className="actions-left">
            <button type="button" className="primary" onClick={() => setCamera(true)} disabled={busy}>Take a geotag photo</button>
            <button type="button" onClick={() => file.current?.click()} disabled={busy}>Upload a photo</button>
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { if (e.target.files?.[0]) uploadPhoto(e.target.files[0]); e.target.value = ''; }} />
          </div>
        </article>

        <form className="gp-box" onSubmit={sendCheckin}>
          <h3>Check in</h3>
          <p className="hint">Shares where the group is right now. Your location is read when you press the button.</p>
          <label>Where you are
            <select value={checkin.kind} onChange={(e) => setCheckin((c) => ({ ...c, kind: e.target.value }))}>
              {KINDS.map((k) => <option key={k} value={k}>{k === 'Scheduled' ? 'Regular check-in' : k}</option>)}
            </select>
          </label>
          <label>Place (optional)<input value={checkin.place} placeholder="e.g. Jaipur Jn, platform 3" onChange={(e) => setCheckin((c) => ({ ...c, place: e.target.value }))} /></label>
          <button type="submit" className="primary" disabled={busy}>Check in with my location</button>
        </form>

        <form className="gp-box" onSubmit={sendDelay}>
          <h3>Report a delay</h3>
          <label>Minutes late<input type="number" min="0" max="1440" required value={delay.minutes} placeholder="e.g. 45" onChange={(e) => setDelay((d) => ({ ...d, minutes: e.target.value }))} /></label>
          <label>Note (optional)<input value={delay.note} placeholder="e.g. Train held at Kota" onChange={(e) => setDelay((d) => ({ ...d, note: e.target.value }))} /></label>
          <p className="hint">Delays over 30 minutes are highlighted for the committee. Send 0 when you are back on time.</p>
          <button type="submit" disabled={busy || delay.minutes === ''}>Report delay</button>
        </form>
      </div>

      {camera && <GeotagCamera label={label} onUpload={sendPhoto} onClose={() => setCamera(false)} />}
    </section>
  );
}
