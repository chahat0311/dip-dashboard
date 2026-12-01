// MEN-08 Committee > Tickets (committee, Fellow, Head). Route: <Route path="/committee/tickets" element={<TicketVerificationPage />} />
// Uses GET /tickets (added for this table); the server already limits rows to the caller's assigned groups.
import { useCallback, useEffect, useState } from 'react';
import { listReviewTickets } from '../../api/tickets.js';
import { ParseBadge, ReviewBadge } from '../../components/tickets/StatusBadge.jsx';
import { formatDateTimeIST } from '../../lib/format.js';
import '../../styles/tickets.css';
import TicketDetailDrawer from './TicketDetailDrawer.jsx';

export default function TicketVerificationPage() {
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  const load = useCallback(async ({ append = false, from = null } = {}) => {
    setLoading(true);
    setError('');
    try {
      const page = await listReviewTickets({ flaggedOnly, cursor: from });
      setItems((prev) => (append ? [...prev, ...page.items] : page.items));
      setCursor(page.next_cursor);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [flaggedOnly]);

  // Start the first load from a callback, not synchronously inside the effect (react-hooks lint rule).
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  return (
    <main className="tk-page">
      <header className="tk-page__head tk-page__head--row">
        <div>
          <h1>Ticket verification</h1>
          <p className="tk-muted">Mismatched dates, times, stations and short connections are flagged in red.</p>
        </div>
        <label className="tk-toggle">
          <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} />
          <span>Show: Flagged only</span>
        </label>
      </header>

      {error && <p className="tk-error" role="alert">{error}</p>}

      <div className="tk-scroll">
        <table className="tk-table">
          <thead>
            <tr><th>Group</th><th>Leg</th><th>Train</th><th>Ticket</th><th>Review</th><th>Problems</th><th>Uploaded</th></tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.ticket.id} className={it.red_count > 0 || it.ticket.review_status === 'flagged' ? 'is-red' : ''}>
                <th scope="row">
                  <button type="button" className="tk-link" onClick={() => setSelected(it)}>{it.group.title ?? it.group.code}</button>
                </th>
                <td>{it.leg ? `Leg ${it.leg.seq}: ${it.leg.from} to ${it.leg.to}` : 'Not matched to a leg'}</td>
                <td>{it.ticket.parsed?.train_no ?? it.leg?.train_no ?? ''}</td>
                <td><ParseBadge status={it.ticket.parse_status} /></td>
                <td><ReviewBadge status={it.ticket.review_status} /></td>
                <td>{it.red_count > 0 ? `${it.red_count} to check` : 'None'}</td>
                <td>{formatDateTimeIST(it.ticket.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && items.length === 0 && (
          <p className="tk-empty">{flaggedOnly ? 'No flagged tickets. Turn off the filter to see every ticket.' : 'No tickets have been uploaded for your groups yet.'}</p>
        )}
      </div>

      {loading && <p role="status">Loading tickets…</p>}
      {cursor && !loading && (
        <button type="button" className="tk-btn" onClick={() => load({ append: true, from: cursor })}>Load more</button>
      )}

      {selected && (
        <TicketDetailDrawer
          item={selected}
          onClose={() => setSelected(null)}
          onChanged={() => load()}
        />
      )}
    </main>
  );
}
