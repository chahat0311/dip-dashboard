// FILE: client/src/pages/committee/TrackingMap.jsx  (route /committee/tracking and the map on the staff Home page)
// Server: GET /api/v1/tracking -> server/src/controllers/tracking.js (latest check-in + delay per group).
// Map library: Leaflet (OpenStreetMap tiles).

// S1.2 (US1) committee view: assigned groups on a map, refreshed every 20 s, delays over 30 min highlighted.
// The server decides what is highlighted (GET /tracking returns `highlighted`), so the rule lives in one place.
// The map is kept focused: it cannot be dragged and ignores page scrolling. Click a group (in the list or its pin)
// to fly to it, pinch on a trackpad or touch screen to zoom, and "Show all groups" to go back.
// ?group=<id> opens with that group selected (the "Show on map" link on a group's page).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
const INDIA = [[6, 67], [37.5, 98]];
const fmt = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const where = (r) => r.place_label || (r.last_checkin ? `${r.last_checkin.latitude.toFixed(4)}, ${r.last_checkin.longitude.toFixed(4)}` : '');
const pointOf = (r) => [r.last_checkin.latitude, r.last_checkin.longitude];

// Popup text for a pin, built with DOM nodes (textContent), so group names can never inject HTML.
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
  const [selected, setSelected] = useState(Number(useSearchParams()[0].get('group')) || null);
  const mapEl = useRef(null), map = useRef(null), markers = useRef(null), pins = useRef(new Map()), placed = useRef(false);

  //     const m = L.map
  // Create the Leaflet map once when the page opens, and remove it when the page closes.
  useEffect(() => {
    const m = L.map(mapEl.current, {
      dragging: false, scrollWheelZoom: false, keyboard: false, boxZoom: false,
      touchZoom: true, doubleClickZoom: true, zoomSnap: 0.25,
      minZoom: 4, maxZoom: 13, maxBounds: INDIA, maxBoundsViscosity: 1,
    }).fitBounds(INDIA);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '&copy; OpenStreetMap contributors',
    }).addTo(m);
    markers.current = L.layerGroup().addTo(m);
    map.current = m;
    // A trackpad pinch arrives as a wheel event with ctrlKey set: zoom around the fingers. Plain scrolling
    // is left to the page, so scrolling past the map never moves it.
    const el = mapEl.current;
    const onWheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      m.setZoomAround(m.mouseEventToContainerPoint(e), m.getZoom() - e.deltaY * 0.02);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { el.removeEventListener('wheel', onWheel); m.remove(); map.current = null; };
  }, []);

  //     let ctl;
  // Fetch positions now and every 20 seconds; a new request cancels the previous one.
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

  const fitAll = useCallback(() => {
    const pts = rows.filter((r) => r.last_checkin).map(pointOf);
    map.current?.closePopup();
    if (pts.length) map.current?.flyToBounds(pts, { padding: [50, 50], maxZoom: 7, duration: 0.6 });
    else map.current?.fitBounds(INDIA);
  }, [rows]);
  const showAll = () => { fitAll(); setSelected(null); };

  // Redraw pins on every refresh; move the view only the first time (or when a group is chosen).
  //     const r = rows.find
  // When a group is selected, fly to its last position and open its popup.
  useEffect(() => {
    if (!map.current) return;
    markers.current.clearLayers();
    pins.current.clear();
    for (const r of rows) {
      if (!r.last_checkin) continue;
      const pin = L.circleMarker(pointOf(r), {
        radius: r.highlighted ? 12 : 9, weight: r.highlighted ? 4 : 2,
        color: r.highlighted ? '#c4610c' : '#0b4a7d', fillColor: r.highlighted ? '#f59a23' : '#2f6fa3', fillOpacity: 0.9,
      }).bindPopup(popupFor(r)).on('click', () => setSelected(r.group.id)).addTo(markers.current);
      pins.current.set(r.group.id, pin);
    }
    if (!placed.current && rows.length) {
      placed.current = true;
      if (!selected) fitAll();
    }
  }, [rows, selected, fitAll]);

  useEffect(() => {
    const r = rows.find((x) => x.group.id === selected);
    if (!map.current || !r?.last_checkin) return;
    map.current.flyTo(pointOf(r), 9, { duration: 0.6 });
    pins.current.get(r.group.id)?.openPopup();
  }, [selected, rows]);

  const delayed = rows.filter((r) => r.highlighted).length;
  return (
    <section className="dip-page">
      <div className="dip-map-head">
        <div>
          <h2>Group tracking</h2>
          <p className="dip-hint">
            Refreshes every 20 seconds{updatedAt && `, last updated ${updatedAt.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}`}.
            {delayed > 0 && ` ${delayed} group${delayed > 1 ? 's' : ''} delayed by more than 30 minutes.`}
            {' '}Click a group to see where it is; pinch to zoom.
          </p>
        </div>
        <button type="button" onClick={showAll}>Show all groups</button>
      </div>
      <div aria-live="polite">{error && <div className="dip-notice error">Could not refresh: {error}.{rows.length > 0 && ' Showing the last data received.'}</div>}</div>

      <div className="dip-map-layout">
        <div ref={mapEl} className="dip-map" role="region" aria-label="Map of group locations" />
        <ul className="dip-group-list" aria-label="Groups">
          {rows.map((r) => (
            <li key={r.group.id}>
              <button type="button" aria-pressed={r.group.id === selected} disabled={!r.last_checkin}
                className={`${r.group.id === selected ? 'is-selected' : ''}${r.highlighted ? ' is-late' : ''}`}
                onClick={() => setSelected(r.group.id)}>
                <strong>{r.group.code} · {r.group.title}</strong>
                <span>{r.last_checkin ? `${r.last_checkin.kind} · ${where(r)} · ${fmt(r.last_checkin.taken_at)}` : 'No check-in yet'}</span>
                <span className={r.highlighted ? 'warn' : ''}>{r.delay_minutes > 0 ? `Delayed ${r.delay_minutes} min` : 'On time'}</span>
              </button>
            </li>
          ))}
          {loaded && rows.length === 0 && !error && <li className="dip-hint">No groups are assigned to you yet.</li>}
        </ul>
      </div>
    </section>
  );
}
