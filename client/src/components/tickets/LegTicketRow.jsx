import { useState } from 'react';
import { confirmFields, submitTypedTicket } from '../../api/tickets.js';
import { formatCheckValue, formatDate, formatDateTimeIST, formatTime, FIELD_LABELS, redChecks } from '../../lib/format.js';
import Submitted from '../ui/Submitted.jsx';
import ConfirmFieldsForm from './ConfirmFieldsForm.jsx';
import PdfDropzone from './PdfDropzone.jsx';
import { ParseBadge, ReviewBadge } from './StatusBadge.jsx';

const SHOWN = [['train_no', 'Train'], ['date', 'Date'], ['time', 'Time'], ['from_station', 'From'], ['to_station', 'To']];

// The leg's planned date and time in India time, to pre-fill the "type the details" form.
const istParts = (iso) => {
  const d = new Date(new Date(iso).getTime() + 330 * 60 * 1000).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
};

/** One approved itinerary leg on REP-09: upload or type the ticket, status, confirm form, and red mismatches. */
export default function LegTicketRow({ leg, itineraryId, entry, onUpload, onChanged, uploading, uploadError }) {
  const [typing, setTyping] = useState(false);
  const ticket = entry?.ticket;
  const checks = entry?.checks ?? [];
  const reds = redChecks(checks);
  const rejected = reds.find((c) => c.rule_code === 'MANUAL_FLAG'); // the committee's comment when it rejected the ticket
  const autoReds = reds.filter((c) => c.rule_code !== 'MANUAL_FLAG');
  const redFields = new Set(reds.map((c) => c.field));
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');

  const submit = async (values) => {
    setSaving(true);
    setFieldErrors({});
    setFormError('');
    try {
      await confirmFields(ticket.id, values);
      await onChanged();
    } catch (err) {
      setFieldErrors(err.fields ?? {});
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const sendTyped = async (values) => {
    setSaving(true);
    setFieldErrors({});
    setFormError('');
    try {
      await submitTypedTicket(itineraryId, leg.id, values);
      setTyping(false);
      await onChanged();
    } catch (err) {
      setFieldErrors(err.fields ?? {});
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };
  const typedForm = (
    <ConfirmFieldsForm
      initial={{ train_no: leg.train_no ?? '', ...istParts(leg.depart_at), from_station: leg.from ?? '', to_station: leg.to ?? '' }}
      intro="Type the details exactly as they are on your ticket (we filled in what your itinerary says). They are checked the same way as an uploaded PDF."
      submitLabel="Submit ticket details"
      saving={saving} errors={fieldErrors} formError={formError} onSubmit={sendTyped}
    />
  );
  const typeToggle = (
    <button type="button" className="tk-link" onClick={() => setTyping((t) => !t)}>
      {typing ? 'Cancel' : 'No PDF? Type the ticket details instead'}
    </button>
  );

  const parsed = ticket?.parsed ?? {};
  return (
    <li className={`tk-leg${reds.length ? ' has-red' : ''}`}>
      <div className="tk-leg__head">
        <div>
          <strong>Leg {leg.seq}: {leg.from} to {leg.to}</strong>
          <div className="tk-muted">
            {leg.mode ? `${leg.mode[0].toUpperCase()}${leg.mode.slice(1)}` : 'Travel'}
            {leg.train_no ? ` ${leg.train_no}` : ''} · departs {formatDateTimeIST(leg.depart_at)}
          </div>
        </div>
        <div className="tk-leg__badges">
          <ParseBadge status={ticket?.parse_status ?? 'none'} />
          {ticket?.parse_status === 'parsed' && <ReviewBadge status={ticket.review_status} />}
        </div>
      </div>

      {!ticket && (
        <>
          {!typing && <PdfDropzone busy={uploading} onFile={(f) => onUpload(leg, f)} />}
          {typeToggle}
          {typing && typedForm}
        </>
      )}

      {ticket?.parse_status === 'queued' && (
        <p className="tk-muted" role="status">Reading your ticket and checking it against the approved itinerary…</p>
      )}

      {ticket?.parse_status === 'needs_confirmation' && (
        <ConfirmFieldsForm
          initial={parsed}
          missing={parsed.missing ?? []}
          saving={saving}
          errors={fieldErrors}
          formError={formError}
          onSubmit={submit}
        />
      )}

      {ticket?.parse_status === 'parsed' && (
        <>
          {ticket.review_status === 'verified' && <Submitted text="Approved by the committee." />}
          {ticket.review_status === 'verified' && ticket.review_note && <p className="tk-muted">Committee note: {ticket.review_note}</p>}
          {rejected && (
            <div className="tk-rejected" role="alert">
              <strong>Rejected by the committee</strong>
              <p>{rejected.found}</p>
              <p className="tk-muted">Upload a corrected ticket below.</p>
            </div>
          )}
          {ticket.review_status !== 'verified' && !rejected && (
            <Submitted text={autoReds.length
              ? 'Ticket submitted. Some details do not match your itinerary (marked in red); the committee will review it.'
              : 'Ticket submitted. Waiting for the committee to approve it.'} />
          )}
          <dl className="tk-values">
            {SHOWN.map(([key, label]) => (
              <div key={key} className={redFields.has(key) ? 'is-red' : ''}>
                <dt>{label}</dt>
                <dd>{key === 'date' ? formatDate(parsed[key]) : key === 'time' ? formatTime(parsed[key]) : parsed[key]}</dd>
              </div>
            ))}
          </dl>
          {autoReds.length > 0 && (
            <ul className="tk-issues" aria-label="Problems found">
              {autoReds.map((c) => (
                <li key={c.id} className="is-red">
                  <strong>{FIELD_LABELS[c.field] ?? c.field}</strong>
                  {c.rule_code === 'LEG_MATCH'
                    ? <span>: {c.found}. Upload it under that leg instead.</span>
                    : <span>: your itinerary says {formatCheckValue(c.field, c.expected)}, the ticket says {formatCheckValue(c.field, c.found)}</span>}
                </li>
              ))}
            </ul>
          )}
          {ticket.parsed?.source === 'typed' && <p className="tk-muted">Typed in by you (no PDF).</p>}
          {ticket.review_status !== 'verified' && (
            <>
              {!typing && <PdfDropzone compact label={rejected ? 'Upload corrected ticket' : 'Replace ticket'} busy={uploading} onFile={(f) => onUpload(leg, f)} />}
              {typeToggle}
              {typing && typedForm}
            </>
          )}
        </>
      )}

      {uploadError && <p className="tk-error" role="alert">{uploadError}</p>}
    </li>
  );
}
