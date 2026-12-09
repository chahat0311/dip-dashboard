// FILE: client/src/components/itinerary/PdfReadButton.jsx  (used by ItineraryPage.jsx and DailyPlan.jsx)
// Server: POST /pdf-read/:kind with kind travel | stay | daily (server/src/controllers/pdfRead.js). Nothing is saved.

// "Read from PDF": the rep picks a ticket, hotel booking or day plan; the server reads it and we pass back
// what it found so the form can be filled in. The rep still checks every field before submitting.
import { useRef, useState } from 'react';
import { readPdf } from '../../api/groups.js';

export default function PdfReadButton({ kind, label, onRead, disabled }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Send the chosen PDF, then hand the fields the server found to the parent form (onRead).
  async function pick(file) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const { fields } = await readPdf(kind, file);
      onRead(fields);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="pdf-read">
      <button type="button" onClick={() => input.current?.click()} disabled={disabled || busy}>
        {busy ? 'Reading…' : label}
      </button>
      <input ref={input} type="file" accept="application/pdf" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      {error && <span className="field-error">{error}</span>}
    </span>
  );
}
