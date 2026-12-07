// Stay bookings for an approved itinerary.
//   mode="rep":    submit each stay's booking reference (and optionally the confirmation PDF), or fix one sent back.
//   mode="review": committee / head see them and verify or send back with a note.
import { useCallback, useEffect, useState } from 'react';
import { decideStayBooking, listStayBookings, submitStayBooking } from '../../api/groups.js';
import { dayLabel } from '../../itineraryHelpers.js';
import Submitted from '../ui/Submitted.jsx';
import '../../styles/tickets.css';

const STATUS = { unreviewed: 'Awaiting approval', verified: 'Verified', flagged: 'Sent back' };

function BookingForm({ itineraryId, stay, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const file = data.get('file');
    setBusy(true);
    setError('');
    try {
      await submitStayBooking(itineraryId, stay.seq, {
        bookingRef: String(data.get('booking_ref') ?? '').trim(),
        note: String(data.get('note') ?? '').trim(),
        file: file && file.size ? file : null,
      });
      await onSaved(`Booking details for ${stay.name} submitted.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="tk-form" onSubmit={send}>
      <div className="tk-form__grid">
        <label className="tk-field"><span>Booking reference</span>
          <input name="booking_ref" required defaultValue={stay.booking?.booking_ref ?? ''} placeholder="e.g. HPP-482913" />
        </label>
        <label className="tk-field"><span>Note (optional)</span>
          <input name="note" defaultValue={stay.booking?.note ?? ''} placeholder="e.g. 2 rooms, paid in advance" />
        </label>
        <label className="tk-field"><span>Booking PDF (optional)</span>
          <input name="file" type="file" accept="application/pdf" />
        </label>
      </div>
      {error && <p className="tk-error" role="alert">{error}</p>}
      <button type="submit" className="tk-btn tk-btn--primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit booking details'}</button>
    </form>
  );
}

export default function StayBookings({ itineraryId, mode = 'rep', canDecide = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const load = useCallback(() => listStayBookings(itineraryId).then(setData).catch((e) => setError(e.message)), [itineraryId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const saved = async (text) => { setDone(text); await load(); };
  async function decide(stay, decision) {
    const note = decision === 'flag' ? window.prompt(`What should the rep fix for ${stay.name}?`) : null;
    if (decision === 'flag' && !note) return;
    try {
      await decideStayBooking(stay.booking.id, decision, note || undefined);
      await saved(decision === 'verify' ? `Booking for ${stay.name} verified.` : `Booking for ${stay.name} sent back to the rep.`);
    } catch (e) {
      setError(e.message);
    }
  }

  if (error) return <p className="tk-error">{error}</p>;
  if (!data) return null;
  if (data.items.length === 0) return <p className="tk-muted">No stays in this itinerary.</p>;

  return (
    <div className="stay-bookings">
      {done && <Submitted text={done} />}
      <ul className="tk-legs">
        {data.items.map((stay) => {
          const b = stay.booking;
          return (
            <li key={stay.seq} className={`tk-leg${b?.review_status === 'flagged' ? ' has-red' : ''}`}>
              <div className="tk-leg__head">
                <div>
                  <strong>Stay {stay.seq}: {stay.name}, {stay.city}</strong>
                  <div className="tk-muted">{dayLabel(stay.check_in)} to {dayLabel(stay.check_out)}</div>
                </div>
                <span className={`chip${b?.review_status === 'flagged' ? ' bad' : ''}`}>{b ? STATUS[b.review_status] : 'Not submitted'}</span>
              </div>
              {b && (
                <p>
                  Booking reference <strong>{b.booking_ref}</strong>{b.note ? ` · ${b.note}` : ''}
                  {b.file_url && <> · <a href={b.file_url} target="_blank" rel="noreferrer">Booking PDF</a></>}
                </p>
              )}
              {b?.review_status === 'flagged' && b.review_note && <p className="tk-error">Sent back: {b.review_note}</p>}
              {mode === 'rep' && data.itinerary_status === 'Approved' && b?.review_status !== 'verified' && (
                <BookingForm key={`${stay.seq}-${b?.created_at ?? 'new'}`} itineraryId={itineraryId} stay={stay} onSaved={saved} />
              )}
              {mode === 'review' && canDecide && b && b.review_status === 'unreviewed' && (
                <div className="gp-actions">
                  <button type="button" onClick={() => decide(stay, 'flag')}>Send back</button>
                  <button type="button" className="primary" onClick={() => decide(stay, 'verify')}>Verify booking</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
