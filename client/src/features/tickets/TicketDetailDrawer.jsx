// Committee side panel for one ticket: the PDF on the left, ticket vs approved itinerary on the right, Verify / Flag.
import { useCallback, useEffect, useState } from 'react';
import { getItinerary } from '../itinerary/itinerary.api.js';
import { flagTicket, getChecks, ticketFileUrl, verifyTicket } from './tickets.api.js';
import { ParseBadge, ReviewBadge } from './StatusBadge.jsx';
import { formatDateTimeIST } from '../../shared/format.js';
import { FIELD_LABELS, formatCheckValue, normalizeLeg } from './ticketFormat.js';

export default function TicketDetailDrawer({ item, onClose, onChanged }) {
  const { ticket, group } = item;
  const [checks, setChecks] = useState([]);
  const [legs, setLegs] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState(null); // null | 'verify' | 'flag'
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = useCallback(async () => {
    try {
      const [c, itinerary] = await Promise.all([getChecks(ticket.id), getItinerary(ticket.itinerary_id)]);
      setChecks(c);
      setLegs((itinerary.legs ?? []).map(normalizeLeg).sort((a, b) => a.seq - b.seq));
    } catch (err) {
      setLoadError(err.message);
    }
  }, [ticket.id, ticket.itinerary_id]);

  // Start the first load from a callback, not synchronously inside the effect (react-hooks lint rule).
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const act = async (fn) => {
    setBusy(true);
    setActionError('');
    try {
      await fn();
      await onChanged();
      onClose();
    } catch (err) {
      setActionError(err.fields?.reason ?? err.message);
    } finally {
      setBusy(false);
    }
  };

  const canReview = ticket.parse_status === 'parsed';
  const fieldChecks = checks.filter((c) => !c.field.startsWith('layover') && c.field !== 'manual');
  const layoverChecks = checks.filter((c) => c.field.startsWith('layover'));
  const manual = checks.filter((c) => c.field === 'manual');
  const rowClass = (c) => (c.flag_level === 'red' ? 'is-red' : '');

  return (
    <div className="tk-overlay" onClick={onClose}>
      <aside className="tk-drawer" role="dialog" aria-modal="true" aria-labelledby="tk-drawer-title" onClick={(e) => e.stopPropagation()}>
        <header className="tk-drawer__head">
          <div>
            <h2 id="tk-drawer-title">{group.title ?? group.code}: ticket {ticket.parsed?.train_no ?? ''}</h2>
            <div className="tk-leg__badges"><ParseBadge status={ticket.parse_status} /><ReviewBadge status={ticket.review_status} /></div>
          </div>
          <button type="button" className="tk-btn" onClick={onClose}>Close</button>
        </header>

        <div className="tk-drawer__body">
          <section className="tk-drawer__pdf" aria-label="Uploaded ticket">
            <iframe title="Uploaded ticket PDF" src={ticketFileUrl(ticket.id)} />
          </section>

          <section className="tk-drawer__compare">
            {loadError && <p className="tk-error" role="alert">{loadError}</p>}
            {ticket.parse_status !== 'parsed' && (
              <p className="tk-notice">The Rep has not confirmed the ticket details yet, so there is nothing to compare.</p>
            )}

            {fieldChecks.length > 0 && (
              <table className="tk-table tk-table--compare">
                <thead><tr><th>Detail</th><th>Approved itinerary</th><th>Ticket</th></tr></thead>
                <tbody>
                  {fieldChecks.map((c) => (
                    <tr key={c.id} className={rowClass(c)}>
                      <th scope="row">{FIELD_LABELS[c.field] ?? c.field}</th>
                      <td>{formatCheckValue(c.field, c.expected)}</td>
                      <td>{formatCheckValue(c.field, c.found)}{c.flag_level === 'red' && <span className="tk-sr"> (does not match)</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {layoverChecks.length > 0 && (
              <>
                <h3>Connections</h3>
                <table className="tk-table tk-table--compare">
                  <thead><tr><th>Connection</th><th>Required</th><th>Actual</th></tr></thead>
                  <tbody>
                    {layoverChecks.map((c) => (
                      <tr key={c.id} className={rowClass(c)}>
                        <th scope="row">{FIELD_LABELS[c.field]}</th>
                        <td>{c.expected}</td>
                        <td>{c.found}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {manual.map((c) => <p key={c.id} className="tk-issues is-red">Flagged by a reviewer: {c.found}</p>)}

            {legs.length > 0 && (
              <>
                <h3>Approved itinerary</h3>
                <ol className="tk-legs-mini">
                  {legs.map((l) => (
                    <li key={l.id} className={l.id === ticket.leg_id ? 'is-current' : ''}>
                      Leg {l.seq}: {l.from} to {l.to}, departs {formatDateTimeIST(l.depart_at)}
                    </li>
                  ))}
                </ol>
              </>
            )}

            {ticket.review_note && <p className="tk-muted">Last review note: {ticket.review_note}</p>}
          </section>
        </div>

        <footer className="tk-drawer__foot">
          {mode === 'verify' && (
            <label className="tk-field">
              <span>Note (optional)</span>
              <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          )}
          {mode === 'flag' && (
            <label className="tk-field">
              <span>Reason for flagging (required)</span>
              <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
          )}
          {actionError && <p className="tk-error" role="alert">{actionError}</p>}
          <div className="tk-actions">
            {mode === null && (
              <>
                <button type="button" className="tk-btn tk-btn--primary" disabled={!canReview || ticket.review_status === 'verified'} onClick={() => setMode('verify')}>Verify</button>
                <button type="button" className="tk-btn tk-btn--danger" onClick={() => setMode('flag')}>Flag</button>
              </>
            )}
            {mode === 'verify' && (
              <>
                <button type="button" className="tk-btn tk-btn--primary" disabled={busy} onClick={() => act(() => verifyTicket(ticket.id, note.trim()))}>{busy ? 'Saving…' : 'Confirm verify'}</button>
                <button type="button" className="tk-btn" disabled={busy} onClick={() => setMode(null)}>Cancel</button>
              </>
            )}
            {mode === 'flag' && (
              <>
                <button type="button" className="tk-btn tk-btn--danger" disabled={busy || reason.trim().length < 3} onClick={() => act(() => flagTicket(ticket.id, reason.trim()))}>{busy ? 'Saving…' : 'Confirm flag'}</button>
                <button type="button" className="tk-btn" disabled={busy} onClick={() => setMode(null)}>Cancel</button>
              </>
            )}
          </div>
        </footer>
      </aside>
    </div>
  );
}
