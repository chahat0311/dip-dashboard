// S1.2 (US1) committee view: assigned groups on a map, refreshed every 20 s, delays over 30 min highlighted.
// The server decides what is highlighted (GET /tracking returns `highlighted`), so the rule lives in one place.
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { apiBaseUrl } from '../../health.js';
import '../../styles/tracking.css';

async function getTracking(signal) {
  const res = await fetch(`${apiBaseUrl()}/api/v1/tracking`, { credentials: 'include', signal });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message || data?.message || `Request failed (${res.status})`);
  return data;
}

const POLL_MS = 20_000;
const fmt = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const where = (r) => r.place_label || (r.last_checkin ? `${r.last_checkin.latitude.toFixed(4)}, ${r.last_checkin.longitude.toFixed(4)}` : '');

function popupFor(r) {
  const box = document.createElement('div');
  const title = document.createElement('strong'); title.textContent = `${r.group.code} ${r.group.title || ''}`.trim();
  const line = document.createElement('div'); line.textContent = `${r.last_checkin.kind} at ${fmt(r.last_checkin.taken_at)}`;
  const place = document.createElement('div'); place.textContent = where(r);
  box.append(title, line, place);
  if (r.delay_minutes > 0) { const d = document.createElement('div'); d.textContent = `Delayed ${r.delay_minutes} min`; box.append(d); }
  return box;
}

export default function TrackingMap() {
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [error, setError] = useState('');
  const mapEl = useRef(null), map = useRef(null), markers = useRef(null), fitted = useRef(false);

  useEffect(() => {
    map.current = L.map(mapEl.current).setView([22.5, 79], 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map.current);
    markers.current = L.layerGroup().addTo(map.current);
    return () => { map.current.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    let ctl;
    async function refresh() {
      ctl?.abort(); ctl = new AbortController();
      try {
        const data = await getTracking(ctl.signal);
        setRows(data); setUpdatedAt(new Date()); setError(''); setLoaded(true);
      } catch (e) { if (e.name !== 'AbortError') { setError(e.message); setLoaded(true); } }
    }
    refresh();
    const t = setInterval(refresh, POLL_MS);
    return () => { clearInterval(t); ctl?.abort(); };
  }, []);

  useEffect(() => {
    if (!map.current) return;
    markers.current.clearLayers();
    const pts = [];
    rows.forEach((r) => {
      if (!r.last_checkin) return;
      const ll = [r.last_checkin.latitude, r.last_checkin.longitude]; pts.push(ll);
      L.circleMarker(ll, {
        radius: r.highlighted ? 12 : 8, weight: r.highlighted ? 4 : 2,
        color: r.highlighted ? '#b42318' : '#0f6b62', fillColor: r.highlighted ? '#f04438' : '#2fb5a5', fillOpacity: 0.85,
      }).bindPopup(popupFor(r)).addTo(markers.current);
    });
    if (pts.length && !fitted.current) { map.current.fitBounds(pts, { padding: [40, 40], maxZoom: 9 }); fitted.current = true; }
  }, [rows]);

  const delayed = rows.filter((r) => r.highlighted).length;
  return (
    <section className="dip-page">
      <h2>Group tracking</h2>
      <p className="dip-hint">
        Refreshes every 20 seconds{updatedAt && `, last updated ${updatedAt.toLocaleTimeString('en-IN')}`}.
        {delayed > 0 && ` ${delayed} group${delayed > 1 ? 's' : ''} delayed by more than 30 minutes.`}
      </p>
      <div aria-live="polite">{error && <div className="dip-notice error">Could not refresh: {error}.{rows.length > 0 && ' Showing the last data received.'}</div>}</div>
      <div ref={mapEl} className="dip-map" role="region" aria-label="Map of group locations" />

      <div className="dip-table-wrap">
        <table className="dip-table">
          <thead><tr><th>Group</th><th>Last seen</th><th>Where</th><th>Delay</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.group.id} className={r.highlighted ? 'dip-row-alert' : ''}>
                <td>{r.group.code} {r.group.title}</td>
                <td>{r.last_checkin ? `${r.last_checkin.kind}, ${fmt(r.last_checkin.taken_at)}` : 'No check-in yet'}</td>
                <td>{where(r)}</td>
                <td>{r.highlighted ? <span className="dip-chip alert">Delayed {r.delay_minutes} min</span>
                  : r.delay_minutes > 0 ? `${r.delay_minutes} min` : 'On time'}</td>
              </tr>
            ))}
            {loaded && rows.length === 0 && !error && <tr><td colSpan={4}>No groups are assigned to you yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
