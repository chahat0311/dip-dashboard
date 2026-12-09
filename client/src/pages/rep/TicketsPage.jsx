// FILE: client/src/pages/rep/TicketsPage.jsx  (route /rep/tickets, rep only)
// Server calls: GET /me, GET /groups/:gid/itineraries, GET /itineraries/:id (to find the approved version
// and its legs), GET /itineraries/:id/tickets, POST /itineraries/:id/tickets (upload).
// Server files: itineraryController.js and components/c4-tickets/*. One LegTicketRow.jsx per leg.
// Page is "locked" until the itinerary is Approved.

// REP-09 Tickets (Group Rep). Route suggestion: <Route path="/rep/tickets" element={<TicketsPage />} />
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getMe } from '../../api/http.js';
import { listItineraryTickets, uploadTicket } from '../../api/tickets.js';
import LegTicketRow from '../../components/tickets/LegTicketRow.jsx';
import { usePolling } from '../../hooks/usePolling.js';
import { normalizeLeg } from '../../lib/format.js';
import '../../styles/tickets.css';

const POLL_MS = 2000;       // A3 5.1: checks are polled every 2 s
const SLOW_AFTER_MS = 60000; // A3 3.3: "Taking longer than usual" after 60 s

export default function TicketsPage() {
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

  // First load: who am I -> my group's approved itinerary -> its legs and tickets.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await getMe();
        const groupId = me.group_id ?? me.group?.id;
        const { items } = await api.get(`/groups/${groupId}/itineraries?limit=20`);
        const approved = items.find((i) => i.status === 'Approved');
        if (!approved) return !cancelled && setPhase('locked');
        const detail = await api.get(`/itineraries/${approved.id}`);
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
  }, []);

  // While any ticket is still being read on the server (parse_status 'queued'), poll every 2 seconds,
  // and show "taking longer than usual" after 60 seconds.
  const hasQueued = entries.some((e) => e.ticket.parse_status === 'queued');
  usePolling(refreshTickets, { intervalMs: POLL_MS, enabled: phase === 'ready' && hasQueued });

  useEffect(() => {
    if (!hasQueued) { setSlow(false); return undefined; }
    const t = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [hasQueued]);

  // Ticket for each leg id, so each row can show its own ticket.
  const byLeg = useMemo(() => new Map(entries.filter((e) => e.ticket.leg_id).map((e) => [e.ticket.leg_id, e])), [entries]);

  // Upload a PDF for one leg, then reload the list (the server starts reading it in the background).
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
