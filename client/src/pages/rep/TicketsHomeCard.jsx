// FILE: client/src/pages/rep/TicketsHomeCard.jsx
// Note: not imported by any page at the moment (the rep Home page shows ticket info itself). Kept for reuse.

// REP-02 Tickets card. `itineraryStatus` and `ticketSummary` come from GET /home/rep (HomeController, C12).
// ticketSummary: { total, uploaded, flagged } - optional.
import { Link } from 'react-router-dom';
import '../../styles/tickets.css';

export default function TicketsHomeCard({ itineraryStatus, ticketSummary }) {
  const unlocked = itineraryStatus === 'Approved';
  const state = !unlocked
    ? 'Locked'
    : !ticketSummary?.uploaded
      ? 'Not uploaded'
      : ticketSummary.flagged > 0
        ? `${ticketSummary.flagged} flagged`
        : `${ticketSummary.uploaded} of ${ticketSummary.total} uploaded`;

  return (
    <section className={`tk-card${unlocked ? '' : ' is-locked'}`} aria-labelledby="tk-card-title">
      <h2 id="tk-card-title">Tickets</h2>
      <p className="tk-card__state">{state}</p>
      {unlocked ? (
        <Link className="tk-btn tk-btn--primary" to="/rep/tickets">Open tickets</Link>
      ) : (
        <>
          <p className="tk-muted">Upload tickets after your itinerary is approved.</p>
          <button type="button" className="tk-btn" disabled aria-disabled="true">Open tickets</button>
        </>
      )}
    </section>
  );
}
