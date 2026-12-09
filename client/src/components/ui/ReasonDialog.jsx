// FILE: client/src/components/ui/ReasonDialog.jsx - used by ItineraryPage.jsx and GroupDetailPage.jsx.

// Small pop-up that asks for a reason, e.g. "Request to edit" or "Request changes".
// onSubmit(reason) returns a promise; an error message from it is shown in the pop-up.
import { useState } from 'react';

export default function ReasonDialog({ title, hint, confirmLabel, onSubmit, onClose }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSubmit(reason.trim());
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="overlay" role="presentation" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" onSubmit={send}>
        <h2 id="dialog-title">{title}</h2>
        <label>
          {hint}
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} maxLength={500} autoFocus required />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="primary" disabled={busy || reason.trim().length < 5}>{busy ? 'Sending…' : confirmLabel}</button>
        </div>
      </form>
    </div>
  );
}
