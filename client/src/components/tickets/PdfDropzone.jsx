// FILE: client/src/components/tickets/PdfDropzone.jsx  (used by LegTicketRow.jsx)
// Drag-and-drop or file picker for one PDF; quick type/size check in the browser, then onFile(file).

import { useRef, useState } from 'react';

const MAX_BYTES = 10 * 1024 * 1024;

/** Drop a PDF or pick one. The server re-checks type (by content) and size; this only saves a round trip. */
export default function PdfDropzone({ onFile, disabled, busy, label = 'Upload PDF', hint = 'Drop the ticket PDF here, or', compact = false }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');

  const accept = (file) => {
    if (!file) return;
    if (file.type !== 'application/pdf') return setError('Upload the ticket as a PDF.');
    if (file.size > MAX_BYTES) return setError('Tickets can be up to 10 MB.');
    setError('');
    return onFile(file);
  };

  return (
    <div
      className={`tk-drop${over ? ' is-over' : ''}${compact ? ' tk-drop--compact' : ''}`}
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) accept(e.dataTransfer.files?.[0]); }}
    >
      {!compact && <span className="tk-drop__hint">{hint}</span>}
      <button type="button" className="tk-btn" disabled={disabled || busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : label}
      </button>
      <input
        ref={input}
        type="file"
        accept="application/pdf"
        hidden
        onChange={(e) => { accept(e.target.files?.[0]); e.target.value = ''; }}
      />
      {error && <p className="tk-error" role="alert">{error}</p>}
    </div>
  );
}
