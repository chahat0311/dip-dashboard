// FILE: client/src/components/tickets/ConfirmFieldsForm.jsx  (shown inside LegTicketRow.jsx)
// When the server could not read every field from the ticket PDF (parse_status 'needs_confirmation'), the rep
// types the missing ones here. LegTicketRow sends them with PATCH /tickets/:id/fields.

import { FIELD_LABELS } from '../../lib/format.js';

const FIELDS = [
  ['train_no', 'text', 'e.g. 22653'],
  ['date', 'date', ''],
  ['time', 'time', ''],
  ['from_station', 'text', 'e.g. MADGAON (MAO)'],
  ['to_station', 'text', 'e.g. VASAI ROAD (BSR)'],
];

/**
 * Inline form pre-filled with whatever the parser could read; `missing` fields are marked.
 * The boxes keep their own text (defaultValue) and are read when the rep confirms: Chrome's date and time
 * boxes lose what was typed if React rewrites them on every keystroke.
 */
export default function ConfirmFieldsForm({ initial = {}, missing = [], saving, errors = {}, formError, onSubmit }) {
  function submit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    onSubmit(Object.fromEntries(FIELDS.map(([k]) => [k, String(data.get(k) ?? '').trim()])));
  }

  return (
    <form className="tk-form" onSubmit={submit} noValidate>
      <p className="tk-form__intro">
        {missing.length > 0
          ? `We could not read ${missing.map((k) => FIELD_LABELS[k]?.toLowerCase() ?? k).join(', ')} from this PDF. Fill in what is missing, check the rest against your ticket, then confirm.`
          : 'Check these details against your ticket, then confirm.'}
      </p>
      <div className="tk-form__grid">
        {FIELDS.map(([key, type, placeholder]) => (
          <label key={key} className={`tk-field${missing.includes(key) ? ' is-missing' : ''}${errors[key] ? ' is-red' : ''}`}>
            <span>{FIELD_LABELS[key]}{missing.includes(key) && ' (missing)'}</span>
            <input name={key} type={type} defaultValue={initial[key] ?? ''} placeholder={placeholder} aria-invalid={Boolean(errors[key])} />
            {errors[key] && <small className="tk-error">{errors[key]}</small>}
          </label>
        ))}
      </div>
      {formError && <p className="tk-error" role="alert">{formError}</p>}
      <button type="submit" className="tk-btn tk-btn--primary" disabled={saving}>
        {saving ? 'Checking…' : 'Confirm details'}
      </button>
    </form>
  );
}
