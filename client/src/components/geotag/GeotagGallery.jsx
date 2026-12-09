// FILE: client/src/components/geotag/GeotagGallery.jsx  (shown on GroupDetailPage.jsx)
// Server: GET /groups/:gid/geotags?date= (server/src/controllers/geotags.js); photo links are short-lived signed URLs.

// A group's geotagged photos for one day (today by default), for the group page.
import { useCallback, useEffect, useState } from 'react';
import { listGeotags } from '../../api/groups.js';

const time = (iso) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });

export default function GeotagGallery({ groupId }) {
  const [date, setDate] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => listGeotags(groupId, date).then(setData).catch((e) => setError(e.message)), [groupId, date]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="hint">Loading…</p>;
  const short = data.items.length < data.per_day;
  return (
    <>
      <div className="gp-box-head">
        <p className={short && data.trip_mode ? 'warn' : ''}>{data.items.length} of {data.per_day} geotags on {new Date(`${data.date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC' })}</p>
        <label className="inline">Day <input type="date" value={date || data.date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      {data.items.length === 0 ? <p className="hint">{data.trip_mode ? 'No geotags yet for this day.' : 'Trip mode is off.'}</p> : (
        <div className="geotag-strip large">
          {data.items.map((t) => (
            <a key={t.id} href={t.photo_url} target="_blank" rel="noreferrer">
              <img src={t.photo_url} alt={`Geotag at ${time(t.taken_at)}`} />
              <span>{time(t.taken_at)} · {t.latitude.toFixed(4)}, {t.longitude.toFixed(4)}{t.place_label ? ` · ${t.place_label}` : ''}</span>
            </a>
          ))}
        </div>
      )}
    </>
  );
}
