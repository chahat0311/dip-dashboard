// FILE: client/src/pages/committee/TicketVerificationPage.jsx  (route /committee/tickets, committee + head)
// Server: GET /api/v1/tickets?status=&group_id=&cursor= (server c4-tickets/ticket.service.js listForReview).
// The filters live in the URL (?status=&group=) so Home page cards can link straight to a filtered list.

// MEN-08 Committee > Tickets (committee and Head). Route: <Route path="/committee/tickets" element={<TicketVerificationPage />} />
// Uses GET /tickets (added for this table); the server already limits rows to the caller's assigned groups.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listReviewTickets } from '../../api/tickets.js';
import { ParseBadge, ReviewBadge } from '../../components/tickets/StatusBadge.jsx';
import { formatDateTimeIST } from '../../lib/format.js';
import '../../styles/tickets.css';
import TicketDetailDrawer from './TicketDetailDrawer.jsx';

const FILTERS = [
  ['', 'All submitted'], ['awaiting', 'Submitted, needs approval'], ['approved', 'Approved'],
  ['needs_change', 'Needs change'], ['unapproved', 'Not yet approved'], ['not_submitted', 'Not submitted'],
];

export default function TicketVerificationPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const groupId = params.get('group') || '';
  const setFilter = (next) => setParams(Object.fromEntries(Object.entries({ status, group: groupId, ...next }).filter(([, v]) => v)));
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  // Load the first page, or append the next page when "Load more" passes the cursor.
  const load = useCallback(async ({ append = false, from = null } = {}) => {
    setLoading(true);
    setError('');
    try {
      const page = await listReviewTickets({ status, groupId, cursor: from });
      setItems((prev) => (append ? [...prev, ...page.items] : page.items));
      setCursor(page.next_cursor);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [status, groupId]);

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
          <span>Show</span>
          <select value={status} onChange={(e) => setFilter({ status: e.target.value })}>
            {FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </header>

      {groupId && (
        <p className="tk-muted">
          Showing one group{items[0] ? `: ${items[0].group.code} ${items[0].group.title}` : ''}.{' '}
          <button type="button" className="tk-link" onClick={() => setFilter({ group: '' })}>Show all groups</button>
        </p>
      )}
      {error && <p className="tk-error" role="alert">{error}</p>}

      <div className="tk-scroll">
        <table className="tk-table">
          <thead>
            <tr><th>Group</th><th>Leg</th><th>Train</th><th>Ticket</th><th>Review</th><th>Problems</th><th>Uploaded</th></tr>
          </thead>
          <tbody>
            {items.map((it) => (it.ticket ? (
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
            ) : (
              <tr key={`leg-${it.leg.id}`}>
                <th scope="row">{it.group.title ?? it.group.code}</th>
                <td>{`Leg ${it.leg.seq}: ${it.leg.from} to ${it.leg.to}`}</td>
                <td>{it.leg.train_no ?? ''}</td>
                <td colSpan={4}>Not submitted</td>
              </tr>
            )))}
          </tbody>
        </table>
        {!loading && items.length === 0 && (
          <p className="tk-empty">{status ? 'No tickets match this filter.' : 'No tickets have been uploaded for your groups yet.'}</p>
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
