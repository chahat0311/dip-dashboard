// After a ticket PDF is read, the rep checks the fields (and fills any the reader missed) before the cross-check.
import { useState } from 'react';
import { FIELD_LABELS } from './ticketFormat.js';

const FIELDS = [
  ['train_no', 'text'],
  ['date', 'date'],
  ['time', 'time'],
  ['from_station', 'text'],
  ['to_station', 'text'],
];

/** Inline form pre-filled with whatever the parser could read. `missing` fields get a prompt. */
export default function ConfirmFieldsForm({ initial = {}, missing = [], saving, errors = {}, formError, onSubmit }) {
  const [values, setValues] = useState(() => Object.fromEntries(FIELDS.map(([k]) => [k, initial[k] ?? ''])));
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  return (
    <form
      className="tk-form"
      onSubmit={(e) => { e.preventDefault(); onSubmit(values); }}
      noValidate
    >
      <p className="tk-form__intro">
        {missing.length > 0
          ? 'We could not read every detail from this PDF. Check the details below against your ticket, fill in anything missing, then confirm.'
          : 'Check these details against your ticket, then confirm.'}
      </p>
      <div className="tk-form__grid">
        {FIELDS.map(([key, type]) => (
          <label key={key} className={`tk-field${missing.includes(key) ? ' is-missing' : ''}${errors[key] ? ' is-red' : ''}`}>
            <span>{FIELD_LABELS[key]}</span>
            <input type={type} value={values[key]} onChange={set(key)} aria-invalid={Boolean(errors[key])} />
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
