// One approved leg on the rep's Tickets page: upload box, read status, confirm form, then red mismatches if any.
import { useState } from 'react';
import { confirmFields } from './tickets.api.js';
import { formatDate, formatDateTimeIST, formatTime } from '../../shared/format.js';
import { FIELD_LABELS, formatCheckValue, redChecks } from './ticketFormat.js';
import Submitted from '../../shared/ui/Submitted.jsx';
import ConfirmFieldsForm from './ConfirmFieldsForm.jsx';
import PdfDropzone from './PdfDropzone.jsx';
import { ParseBadge, ReviewBadge } from './StatusBadge.jsx';

const SHOWN = [['train_no', 'Train'], ['date', 'Date'], ['time', 'Time'], ['from_station', 'From'], ['to_station', 'To']];

/** One approved itinerary leg on REP-09: upload, status, confirm form, and red mismatches. */
export default function LegTicketRow({ leg, entry, onUpload, onChanged, uploading, uploadError }) {
  const ticket = entry?.ticket;
  const checks = entry?.checks ?? [];
  const reds = redChecks(checks);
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
        <PdfDropzone busy={uploading} onFile={(f) => onUpload(leg, f)} />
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
          {ticket.review_status === 'unreviewed' && reds.length === 0 && <Submitted text="Ticket submitted. Waiting for the committee to approve it." />}
          <dl className="tk-values">
            {SHOWN.map(([key, label]) => (
              <div key={key} className={redFields.has(key) ? 'is-red' : ''}>
                <dt>{label}</dt>
                <dd>{key === 'date' ? formatDate(parsed[key]) : key === 'time' ? formatTime(parsed[key]) : parsed[key]}</dd>
              </div>
            ))}
          </dl>
          {reds.length > 0 && (
            <ul className="tk-issues" aria-label="Problems found">
              {reds.map((c) => (
                <li key={c.id} className="is-red">
                  <strong>{FIELD_LABELS[c.field] ?? c.field}</strong>
                  {c.rule_code === 'MANUAL_FLAG'
                    ? <span>: flagged by the committee. {c.found}</span>
                    : <span>: expected {formatCheckValue(c.field, c.expected)}, found {formatCheckValue(c.field, c.found)}</span>}
                </li>
              ))}
            </ul>
          )}
          {reds.length > 0 && ticket.review_status !== 'verified' && (
            <PdfDropzone compact label="Replace ticket" busy={uploading} onFile={(f) => onUpload(leg, f)} />
          )}
          {ticket.review_status === 'verified' && ticket.review_note && (
            <p className="tk-muted">Committee note: {ticket.review_note}</p>
          )}
        </>
      )}

      {uploadError && <p className="tk-error" role="alert">{uploadError}</p>}
    </li>
  );
}
