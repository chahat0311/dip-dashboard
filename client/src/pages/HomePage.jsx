// FILE: client/src/pages/HomePage.jsx  (route /home, every role)
// Server calls (api/groups.js): GET /groups and GET /trip-mode (staff), GET /groups/:id, GET /groups/:id/daily-plan
// and GET /constraints (rep). Server files: controllers/groups.js, geotags.js, dailyPlan.js, constraints.js.
// Also shows: TrackingMap.jsx (staff map), TripModeSwitch.jsx (head), TripPanel.jsx (rep geotags/check-ins).

// Home dashboard: what needs this person's attention, by role. Every card links to the page that deals with it.
//   Committee / Head: counts that open filtered pages, then the group map.
//   Rep: their trip at a glance (next departure, itinerary, stays, next day's plan, places not allowed, members).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getDailyPlan, getGroup, getTripMode, listGroups, listRestrictions } from '../api/groups.js';
import TripModeSwitch from '../components/geotag/TripModeSwitch.jsx';
import TripPanel from '../components/geotag/TripPanel.jsx';
import { formatDateTimeIST } from '../lib/format.js';
import { dayLabel } from '../itineraryHelpers.js';
import TrackingMap from './committee/TrackingMap.jsx';
import { pendingTickets, ticketsLink } from './groups/groupLabels.js';
import '../styles/groups.css';

// A clickable number card that opens a filtered page.
const Stat = ({ to, value, label, alert }) => (
  <Link to={to} className={`gp-stat${alert && value > 0 ? ' alert' : ''}`}><strong>{value}</strong><span>{label}</span></Link>
);

const count = (groups, test) => groups.filter(test).length;
const sum = (groups, key) => groups.reduce((n, g) => n + g[key], 0);
const todayIST = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
const daysUntil = (when) => Math.ceil((new Date(when) - Date.now()) / 86_400_000);
const place = (station, city) => station || city;

// Tiny loader hook: run `load()` once, and again whenever `key` changes; returns [data, error].
function useLoad(load, key) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when `key` changes
  useEffect(() => { load().then(setData).catch((e) => setError(e.message)); }, [key]);
  return [data, error];
}

// Committee / head home: counts across their groups (tickets waiting, flagged, missing, delays...) + map.
function StaffHome({ user }) {
  const [version, setVersion] = useState(0); // bumped when trip mode changes, to reload the counts
  const [data, error] = useLoad(() => Promise.all([listGroups().then((d) => d.items), getTripMode()]), version);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="hint">Loading…</p>;
  const [groups, trip] = data;
  return (
    <>
      <TripModeSwitch canChange={user.role === 'head'} onChange={() => setVersion((v) => v + 1)} />
      <div className="gp-stats">
        <Stat to="/groups" value={groups.length} label="Groups" />
        <Stat to="/groups?show=review" value={count(groups, (g) => g.itinerary_status === 'Pending review' && g.itinerary_check === 'Passed')} label="Itineraries to review" alert />
        <Stat to="/groups?show=none" value={count(groups, (g) => !g.itinerary_status)} label="No itinerary yet" />
        <Stat to={ticketsLink({ status: 'awaiting' })} value={sum(groups, 'tickets_awaiting')} label="Tickets awaiting approval" alert />
        <Stat to={ticketsLink({ status: 'needs_change' })} value={sum(groups, 'tickets_flagged')} label="Tickets needing change" />
        <Stat to={ticketsLink({ status: 'not_submitted' })} value={sum(groups, 'tickets_missing')} label="Tickets not submitted" />
        <Stat to="/groups?show=delayed" value={count(groups, (g) => g.delay_minutes > 30)} label="Groups delayed 30+ min" alert />
        {trip.on && <Stat to="/groups?show=geotags" value={count(groups, (g) => g.geotags_today < trip.geotags_per_day)} label={`Groups short of ${trip.geotags_per_day} geotags today`} alert />}
      </div>
      <TrackingMap />
    </>
  );
}

// Rep home: their group's next departure, itinerary status, stays, the next planned day, restricted places,
// members, and the trip-mode panel for geotags.
function RepHome({ user }) {
  const [version, setVersion] = useState(0); // bumped after a check-in, delay or geotag, to refresh the cards
  const [data, error] = useLoad(() => Promise.all([
    getGroup(user.group_id), getDailyPlan(user.group_id).catch(() => ({ days: [] })), listRestrictions().catch(() => []),
  ]), `${user.group_id}-${version}`);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="hint">Loading…</p>;
  const [{ group: g, members, legs, stays, checkins }, plan, restrictions] = data;
  // Work out "what's next" from the loaded data.
  const next = legs.find((l) => new Date(l.depart_at) > new Date());
  const nextDay = plan.days.find((d) => d.date >= todayIST());
  const days = next ? daysUntil(next.depart_at) : null;

  return (
    <>
      <p className="hint">{g.code} · {g.title} · going to {g.city}, {g.state}</p>
      <div className="gp-stats">
        <Link to="/rep/itinerary" className="gp-stat"><strong>{g.itinerary_status || 'Not submitted'}</strong><span>Itinerary</span></Link>
        <Stat to="/rep/tickets" value={pendingTickets(g)} label="Tickets pending" alert />
        <Stat to="/rep/tickets" value={g.tickets_verified} label="Tickets approved" />
        <Link to="/my-group" className="gp-stat"><strong>{members.length}</strong><span>Members</span></Link>
        <Link to="/places" className={`gp-stat${restrictions.length ? ' alert' : ''}`}><strong>{restrictions.length}</strong><span>Places not allowed</span></Link>
      </div>

      <TripPanel group={g} onChange={() => setVersion((v) => v + 1)} />

      <div className="home-grid">
        <article className="gp-box">
          <h3>Next departure</h3>
          {next ? (
            <>
              <p className="big">{days <= 0 ? 'Today' : `In ${days} day${days > 1 ? 's' : ''}`}</p>
              <p>{place(next.from_station, next.from_city)} → {place(next.to_station, next.to_city)}</p>
              <p className="hint">{formatDateTimeIST(next.depart_at)} · {next.mode}{next.train_no ? ` ${next.train_no}` : ''}</p>
            </>
          ) : <p className="hint">{legs.length ? 'No upcoming travel.' : 'Add your travel on the Itinerary page.'}</p>}
        </article>

        <article className="gp-box">
          <h3>{nextDay?.date === todayIST() ? "Today's plan" : 'Next day in your plan'}</h3>
          {nextDay ? (
            <>
              <p><strong>{dayLabel(nextDay.date)}</strong>{nextDay.title && ` · ${nextDay.title}`}</p>
              <ul className="gp-list">{nextDay.tasks.slice(0, 5).map((t, i) => <li key={i}>{t.time && `${t.time} `}{t.title}{t.place && ` · ${t.place}`}</li>)}</ul>
            </>
          ) : <p className="hint">No days planned yet.</p>}
          <Link to="/rep/itinerary">Open the itinerary →</Link>
        </article>

        <article className="gp-box">
          <h3>Last check-in</h3>
          <p>{checkins[0] ? `${checkins[0].kind} · ${checkins[0].place_label || 'pinned location'}` : 'No check-in yet.'}</p>
          {checkins[0] && <p className="hint">{formatDateTimeIST(checkins[0].taken_at)}</p>}
          <p className={g.delay_minutes > 30 ? 'warn' : ''}>{g.delay_minutes > 0 ? `Delay reported: ${g.delay_minutes} min` : 'No delay reported'}</p>
        </article>
      </div>

      <article className="gp-box">
        <div className="gp-box-head">
          <h3>{g.itinerary_status === 'Approved' ? 'Your approved itinerary' : 'Your itinerary'}
            {g.itinerary_status && <span className="chip">{g.itinerary_status}</span>}</h3>
          <Link to="/rep/itinerary">Open →</Link>
        </div>
        {legs.length === 0 ? <p className="hint">Nothing submitted yet.</p> : (
          <table className="dip-table">
            <thead><tr><th>Leg</th><th>From</th><th>To</th><th>Travel</th><th>Departs</th><th>Arrives</th></tr></thead>
            <tbody>
              {legs.map((l) => (
                <tr key={l.id}><td>{l.seq}</td><td>{place(l.from_station, l.from_city)}</td><td>{place(l.to_station, l.to_city)}</td>
                  <td>{l.mode}{l.train_no ? ` ${l.train_no}` : ''}</td><td>{formatDateTimeIST(l.depart_at)}</td><td>{formatDateTimeIST(l.arrive_at)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        {stays.length > 0 && (
          <>
            <h3>Where you stay</h3>
            <ul className="gp-list">
              {stays.map((s) => (
                <li key={s.seq}>{s.name}, {s.city} · {dayLabel(s.check_in)} to {dayLabel(s.check_out)}
                  {s.location_link && <> · <a href={s.location_link} target="_blank" rel="noreferrer">map</a></>}</li>
              ))}
            </ul>
          </>
        )}
      </article>
    </>
  );
}

// Pick the staff or rep version by role.
export default function HomePage({ user }) {
  return (
    <section className="gp-page">
      <h2>Welcome, {user.name}</h2>
      {user.role === 'rep' && <RepHome user={user} />}
      {['committee', 'head'].includes(user.role) && <StaffHome user={user} />}
    </section>
  );
}
