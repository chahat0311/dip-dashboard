// FILE: client/src/pages/groups/GroupsPage.jsx  (route /groups, committee + head)
// Server: GET /groups (controllers/groups.js summary per group) and GET /trip-mode (controllers/geotags.js).

// Committee and Head: one card per group they can see, with filter tabs (?show=...).
// The card opens the group's page; each tag on a card opens the page for that tag.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getTripMode, listGroups } from '../../api/groups.js';
import { GROUP_FILTERS, pendingTickets, ticketsLink } from './groupLabels.js';
import '../../styles/groups.css';

export default function GroupsPage() {
  const [groups, setGroups] = useState(null);
  const [error, setError] = useState('');
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const show = params.get('show') || 'all';

  const [trip, setTrip] = useState(null);

  useEffect(() => {
    listGroups().then((d) => setGroups(d.items)).catch((e) => setError(e.message));
    getTripMode().then(setTrip).catch(() => {});
  }, []);

  // Apply the chosen filter tab (definitions in groupLabels.js).
  const [, , test] = GROUP_FILTERS.find(([key]) => key === show) || GROUP_FILTERS[0];
  const shown = groups?.filter(test);
  const stop = (e) => e.stopPropagation(); // a tag opens its own page, not the card's

  return (
    <section className="gp-page">
      <header>
        <h1>Groups</h1>
        <p className="hint">Open a card to see its members, itinerary and tickets. Tags open their own page.</p>
      </header>
      {error && <p className="error">{error}</p>}

      {groups && (
        <nav className="gp-tabs" aria-label="Filter groups">
          {GROUP_FILTERS.filter(([key]) => key !== 'geotags' || trip?.on).map(([key, label, t]) => (
            <button key={key} type="button" className={key === show ? 'active' : ''} aria-pressed={key === show}
              onClick={() => setParams(key === 'all' ? {} : { show: key })}>
              {label} <span>{groups.filter(t).length}</span>
            </button>
          ))}
        </nav>
      )}

      {shown?.length === 0 && <p className="hint">No groups match this filter.</p>}
      <div className="gp-grid">
        {shown?.map((g) => (
          <article key={g.id} className="gp-card" onClick={() => navigate(`/groups/${g.id}`)}>
            <Link to={`/groups/${g.id}`} className="gp-title" onClick={stop}>{g.title}</Link>
            <span className="gp-sub">{g.code} · GR {g.rep_name}</span>
            <span className="gp-sub">{g.city}, {g.state}</span>
            <span className="gp-tags">
              <Link to={`/groups/${g.id}#itinerary`} onClick={stop} className="tag">{g.itinerary_status || 'No itinerary yet'}</Link>
              {pendingTickets(g) > 0 && (
                <Link to={ticketsLink({ group: g.id, status: g.tickets_missing ? 'not_submitted' : 'unapproved' })} onClick={stop} className="tag">
                  {pendingTickets(g)} ticket{pendingTickets(g) > 1 ? 's' : ''} pending
                </Link>
              )}
              {trip?.on && (
                <Link to={`/groups/${g.id}#geotags`} onClick={stop} className={`tag${g.geotags_today < trip.geotags_per_day ? ' attn' : ''}`}>
                  Geotags {g.geotags_today}/{trip.geotags_per_day}
                </Link>
              )}
              {g.delay_minutes > 30 && (
                <Link to={`/committee/tracking?group=${g.id}`} onClick={stop} className="tag attn">Delayed {g.delay_minutes} min</Link>
              )}
            </span>
          </article>
        ))}
      </div>
    </section>
  );
}
