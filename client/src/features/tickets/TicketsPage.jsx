// REP-09 Tickets (group rep, US5). Opens once the itinerary is approved: one row per leg to upload its ticket PDF.
// While a ticket is being read on the job queue the page polls every 2 s; red rows show what does not match.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getItinerary, listItineraries } from '../itinerary/itinerary.api.js';
import { listItineraryTickets, uploadTicket } from './tickets.api.js';
import LegTicketRow from './LegTicketRow.jsx';
import { usePolling } from '../../shared/usePolling.js';
import { normalizeLeg } from './ticketFormat.js';
import './tickets.css';

const POLL_MS = 2000;       // A3 5.1: checks are polled every 2 s
const SLOW_AFTER_MS = 60000; // A3 3.3: "Taking longer than usual" after 60 s

export default function TicketsPage({ user }) {
  const [phase, setPhase] = useState('loading'); // loading | locked | ready | error
  const [error, setError] = useState('');
  const [itinerary, setItinerary] = useState(null);
  const [legs, setLegs] = useState([]);
  const [entries, setEntries] = useState([]);
  const [uploadingLeg, setUploadingLeg] = useState(null);
  const [uploadErrors, setUploadErrors] = useState({});
  const [slow, setSlow] = useState(false);

  const refreshTickets = useCallback(async (id = itinerary?.id) => {
    if (id) setEntries(await listItineraryTickets(id));
  }, [itinerary?.id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { items } = await listItineraries(user.group_id);
        const approved = items.find((i) => i.status === 'Approved');
        if (!approved) return !cancelled && setPhase('locked');
        const detail = await getItinerary(approved.id);
        const tickets = await listItineraryTickets(approved.id);
        if (cancelled) return;
        setItinerary(approved);
        setLegs((detail.legs ?? []).map(normalizeLeg).sort((a, b) => a.seq - b.seq));
        setEntries(tickets);
        setPhase('ready');
      } catch (err) {
        if (!cancelled) { setError(err.message); setPhase('error'); }
      }
    })();
    return () => { cancelled = true; };
  }, [user.group_id]);

  const hasQueued = entries.some((e) => e.ticket.parse_status === 'queued');
  usePolling(refreshTickets, { intervalMs: POLL_MS, enabled: phase === 'ready' && hasQueued });

  useEffect(() => {
    if (!hasQueued) { setSlow(false); return undefined; }
    const t = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [hasQueued]);

  const byLeg = useMemo(() => new Map(entries.filter((e) => e.ticket.leg_id).map((e) => [e.ticket.leg_id, e])), [entries]);

  const handleUpload = async (leg, file) => {
    setUploadingLeg(leg.id);
    setUploadErrors((prev) => ({ ...prev, [leg.id]: '' }));
    try {
      await uploadTicket(itinerary.id, file, leg.id);
      await refreshTickets();
    } catch (err) {
      setUploadErrors((prev) => ({ ...prev, [leg.id]: err.message }));
    } finally {
      setUploadingLeg(null);
    }
  };

  return (
    <main className="tk-page">
      <header className="tk-page__head">
        <h1>Tickets</h1>
        <p className="tk-muted">Upload the booked ticket for each leg. We read it and check it against your approved itinerary.</p>
      </header>

      {phase === 'loading' && <p role="status">Loading your itinerary…</p>}
      {phase === 'error' && <p className="tk-error" role="alert">{error}</p>}

      {phase === 'locked' && (
        <section className="tk-locked">
          <h2>Upload tickets after your itinerary is approved</h2>
          <p>Once the committee approves your itinerary, you can upload a ticket for each leg here.</p>
          <Link className="tk-btn" to="/rep/itinerary">Open itinerary</Link>
        </section>
      )}

      {phase === 'ready' && (
        <>
          {slow && <p className="tk-notice" role="status">Taking longer than usual. Your upload is safe and will finish checking soon.</p>}
          <ul className="tk-legs">
            {legs.map((leg) => (
              <LegTicketRow
                key={leg.id}
                leg={leg}
                entry={byLeg.get(leg.id)}
                uploading={uploadingLeg === leg.id}
                uploadError={uploadErrors[leg.id]}
                onUpload={handleUpload}
                onChanged={refreshTickets}
              />
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
