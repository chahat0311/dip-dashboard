// FILE: client/src/pages/past-projects/ImportPanel.jsx  (head: import past projects from a spreadsheet)
// Shown on PastProjectsPage.jsx. Server: POST /past-projects/import[?dry_run=true]
// (server/src/components/c8-past-projects/past-project.import.js + service.js).
// Two steps: choosing a file runs a dry run (preview counts, nothing saved); "Import" runs it for real.

import { useRef, useState } from 'react';
import { importProjects } from '../../api/pastProjects.js';

const TEMPLATE = 'Project Name,Year,Group,Link\n';

// Download an empty CSV with the expected column headers.
function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'past-projects-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}

/** Head only: choose an .xlsx/.csv, see what would change, then import. */
export default function ImportPanel({ onImported }) {
  const input = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const reset = () => { setFile(null); setPreview(null); setError(''); if (input.current) input.current.value = ''; };

  const choose = async (e) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setDone(null);
    setError('');
    setPreview(null);
    setFile(picked);
    setBusy(true);
    try {
      setPreview(await importProjects(picked, { dryRun: true }));
    } catch (err) {
      setError(err.message);
      setFile(null);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await importProjects(file);
      setDone(result);
      reset();
      await onImported();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const changes = preview ? preview.inserted + preview.updated : 0;
  return (
    <section className="pp-import" aria-labelledby="pp-import-title">
      <div className="pp-import__head">
        <div>
          <h2 id="pp-import-title">Add data from a file</h2>
          <p className="pp-muted">
            Upload an Excel (.xlsx) or CSV file with the columns <strong>Project Name</strong>, <strong>Year</strong>,
            and optionally <strong>Group</strong> and <strong>Link</strong>. Projects already listed are updated, not duplicated.
          </p>
        </div>
        <div className="pp-actions">
          <button type="button" className="pp-btn" onClick={downloadTemplate}>Download template</button>
          <button type="button" className="pp-btn pp-btn--primary" disabled={busy} onClick={() => input.current?.click()}>
            {busy && !preview ? 'Checking file…' : 'Choose file'}
          </button>
          <input ref={input} type="file" hidden accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={choose} />
        </div>
      </div>

      {error && <p className="pp-error" role="alert">{error}</p>}

      {done && (
        <p className="pp-success" role="status">
          Imported: {done.inserted} added, {done.updated} updated, {done.unchanged} unchanged.
        </p>
      )}

      {preview && (
        <div className="pp-preview" role="status">
          <p>
            <strong>{file?.name}</strong>: {preview.inserted} new, {preview.updated} updated, {preview.unchanged} unchanged
            {preview.skipped > 0 && <>, <span className="pp-warn">{preview.skipped} skipped</span></>}
            {preview.duplicates_in_file > 0 && <>, {preview.duplicates_in_file} repeated in the file</>}.
          </p>
          {preview.notes.map((n) => <p key={n} className="pp-note">{n}</p>)}
          {preview.issues.length > 0 && (
            <details>
              <summary>Rows that will be skipped ({preview.skipped})</summary>
              <ul>
                {preview.issues.map((i) => (
                  <li key={`${i.sheet}-${i.row}`}>{i.sheet}, row {i.row}: {i.reason}</li>
                ))}
              </ul>
            </details>
          )}
          <div className="pp-actions">
            <button type="button" className="pp-btn pp-btn--primary" disabled={busy || changes === 0} onClick={confirm}>
              {busy ? 'Importing…' : changes === 0 ? 'Nothing to import' : `Import ${changes} project${changes === 1 ? '' : 's'}`}
            </button>
            <button type="button" className="pp-btn" disabled={busy} onClick={reset}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
