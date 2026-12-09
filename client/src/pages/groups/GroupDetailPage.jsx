// FILE: client/src/pages/groups/GroupDetailPage.jsx  (routes /groups/:id for staff, /my-group for the rep)
// Server calls (api/groups.js): GET /groups/:id (controllers/groups.js), POST /itineraries/:id/decision
// (controllers/reviewController.js), POST /edit-requests/:id/decision (controllers/editRequests.js).
// Embedded: DailyPlan.jsx (read-only here), GeotagGallery.jsx (today's photos), ReasonDialog.jsx (send back).

// One group in full: where they are, members, itinerary with ticket status per leg, a link to their pin on
// the map, and a placeholder for LMS submissions. Committee and Head can approve the itinerary, send it back,
// and allow or decline the rep's request to edit it.
// Reps see their own group here as "My group" (groupId prop), without the map and committee links.
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { decideEditRequest, decideItinerary, getGroup } from '../../api/groups.js';
import ReasonDialog from '../../components/ui/ReasonDialog.jsx';
import Submitted from '../../components/ui/Submitted.jsx';
import DailyPlan from '../../components/itinerary/DailyPlan.jsx';
import GeotagGallery from '../../components/geotag/GeotagGallery.jsx';
import { dayLabel } from '../../itineraryHelpers.js';
import { formatDateTimeIST } from '../../lib/format.js';
import { pendingTickets, ticketLabel, ticketsLink } from './groupLabels.js';
import '../../styles/groups.css';

export default function GroupDetailPage({ user, groupId }) {
  const params = useParams();
  const id = groupId ?? params.id;
  const isRep = user.role === 'rep';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [askChanges, setAskChanges] = useState(false);
  const canDecide = ['committee', 'head'].includes(user.role);

  // Load everything about the group in one request; reloaded after every decision.
  const load = useCallback(() => getGroup(id).then(setData).catch((e) => setError(e.message)), [id]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  // Links like /groups/3#itinerary jump to that section once it has loaded.
  const { hash } = useLocation();
  useEffect(() => {
    if (data && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
  }, [data, hash]);

  // Run a decision (approve / send back / allow / decline), show a confirmation and reload.
  async function act(promise, text) {
    setError('');
    try {
      await promise;
      setDone(text);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  if (!data) return error ? <p className="error">{error}</p> : <p className="hint">Loading…</p>;
  const { group: g, members, legs, stays, checkins, edit_request: request } = data;
  const last = checkins[0];

  return (
    <section className="gp-page">
      <header>
        <h1>{g.title}</h1>
        <p className="hint">{g.code} · GR {g.rep_name} · {g.theme} · {g.city}, {g.state}</p>
      </header>
      {done && <Submitted text={done} />}
      {error && <p className="error" role="alert">{error}</p>}

      {canDecide && request && (
        <div className="gp-banner">
          <div><strong>The rep asked to edit the itinerary</strong><p>“{request.reason}”</p></div>
          <button type="button" onClick={() => act(decideEditRequest(request.id, 'decline'), 'Edit request declined.')}>Decline</button>
          <button type="button" className="primary" onClick={() => act(decideEditRequest(request.id, 'allow'), 'Rep can now edit the itinerary.')}>Allow edit</button>
        </div>
      )}

      <div className="gp-detail">
        <article className="gp-box">
          <h3>Where they are</h3>
          <p>{last ? `${last.kind} · ${last.place_label || 'pinned location'}` : 'No check-in yet.'}</p>
          {last && <p className="hint">{formatDateTimeIST(last.taken_at)}</p>}
          <p className={g.delay_minutes > 30 ? 'warn' : ''}>{g.delay_minutes > 0 ? `Delayed ${g.delay_minutes} min` : 'On time'}</p>
          {!isRep && <Link to={`/committee/tracking?group=${g.id}`}>Show on map →</Link>}
        </article>

        <article className="gp-box">
          <h3>Members ({members.length})</h3>
          <ul className="gp-list">
            {members.map((m) => <li key={m.email}>{m.name}{m.is_rep && <span className="chip">GR</span>}{m.housing_block && <span className="hint"> · {m.housing_block}</span>}</li>)}
          </ul>
        </article>

        <article className="gp-box">
          <h3>Tickets</h3>
          <p>{pendingTickets(g)} pending</p>
          {isRep ? <Link to="/rep/tickets">Open your tickets →</Link> : (
            <ul className="gp-links">
              <li><Link to={ticketsLink({ group: g.id, status: 'not_submitted' })}>{g.tickets_missing} not submitted</Link></li>
              <li><Link to={ticketsLink({ group: g.id, status: 'awaiting' })}>{g.tickets_awaiting} awaiting approval</Link></li>
              <li><Link to={ticketsLink({ group: g.id, status: 'needs_change' })}>{g.tickets_flagged} need change</Link></li>
              <li><Link to={ticketsLink({ group: g.id, status: 'approved' })}>{g.tickets_verified} approved</Link></li>
            </ul>
          )}
        </article>

        <article className="gp-box">
          <h3>LMS submissions</h3>
          <p className="hint">Coming soon: the group's LMS submission links will show here.</p>
        </article>
      </div>

      <article className="gp-box" id="itinerary">
        <div className="gp-box-head">
          <h3>Itinerary {g.itinerary_status && <span className="chip">{`Version ${g.itinerary_version} · ${g.itinerary_status}`}</span>}</h3>
          {canDecide && g.itinerary_status === 'Pending review' && (g.itinerary_check === 'Passed' ? (
            <div className="gp-actions">
              <button type="button" onClick={() => setAskChanges(true)}>Request changes</button>
              <button type="button" className="primary" onClick={() => act(decideItinerary(g.itinerary_id, 'approve'), 'Itinerary approved.')}>Approve</button>
            </div>
          ) : g.itinerary_check === 'Running'
            ? <p className="hint">The automatic check is still running. Refresh in a moment.</p>
            : <p className="warn">The automatic check failed. The rep has to fix it before it can be approved.</p>)}
        </div>
        {legs.length === 0 ? <p className="hint">No itinerary submitted yet.</p> : (
          <table className="dip-table">
            <thead><tr><th>Leg</th><th>From</th><th>To</th><th>Train</th><th>Departs</th><th>Arrives</th><th>Ticket</th></tr></thead>
            <tbody>
              {legs.map((l) => (
                <tr key={l.id}>
                  <td>{l.seq}</td>
                  <td>{l.from_station || l.from_city}</td>
                  <td>{l.to_station || l.to_city}</td>
                  <td>{l.train_no || l.mode}</td>
                  <td>{formatDateTimeIST(l.depart_at)}</td>
                  <td>{formatDateTimeIST(l.arrive_at)}</td>
                  <td>{ticketLabel(l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </article>

      <article className="gp-box" id="geotags">
        <h3>Geotags</h3>
        <GeotagGallery groupId={g.id} />
      </article>

      <div className="home-grid">
        <article className="gp-box">
          <h3>Where they stay</h3>
          {stays.length === 0 ? <p className="hint">No stays added yet.</p> : (
            <ul className="gp-list">
              {stays.map((st) => (
                <li key={st.seq}><strong>{st.name}</strong>, {st.city} · {dayLabel(st.check_in)} to {dayLabel(st.check_out)}
                  {st.address && <> · {st.address}</>}
                  {st.location_link && <> · <a href={st.location_link} target="_blank" rel="noreferrer">map</a></>}</li>
              ))}
            </ul>
          )}
        </article>
        {!isRep && (
          <article className="gp-box">
            <h3>Daily plan</h3>
            <DailyPlan groupId={g.id} readOnly />
          </article>
        )}
      </div>

      {user.role === 'head' && <p><Link to="/manifest">Open the travel manifest →</Link></p>}

      {askChanges && (
        <ReasonDialog
          title="Request changes"
          hint="Tell the rep what to change. They will see this with the itinerary."
          confirmLabel="Send back to rep"
          onSubmit={(body) => act(decideItinerary(g.itinerary_id, 'request_changes', body), 'Sent back to the rep.').then(() => setAskChanges(false))}
          onClose={() => setAskChanges(false)}
        />
      )}
    </section>
  );
}
