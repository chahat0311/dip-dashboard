// FILE: client/src/pages/manifest/ManifestPage.jsx  (route /manifest, head only)
// Server (api/exports.js): POST /exports/manifest to start, GET /exports/:id polled every second until ready,
// GET /exports for recent files, then the browser opens /exports/:id/download (a signed link to the .xlsx).
// Server files: server/src/components/c9-manifest/*. The summary at the top is TravelSummary.jsx.

// Head's Travel manifest page: who is leaving and coming back, by housing block (TravelSummary), and the Excel
// manifest: choose the departure dates to include (or all), then download. The file has four sheets:
// Students leaving, Students returning (each with housing block), By time and All legs.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getExport, listExports, startManifestExport } from '../../api/exports.js';
import { usePolling } from '../../hooks/usePolling.js';
import { formatDateTimeIST } from '../../lib/format.js';
import TravelSummary from './TravelSummary.jsx';
import '../../styles/tickets.css';
import '../../styles/groups.css';

// Export date ranges come back as timestamps of IST midnight; show them as dd/mm/yyyy in India time.
const showDay = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }) : null);

const POLL_MS = 1000;        // A3 5.1: exports are polled every 1 s
const SLOW_AFTER_MS = 10000; // the target is under 10 s

export default function ExportPage() {
  const [phase, setPhase] = useState('idle'); // idle | generating | error
  const [jobId, setJobId] = useState(null);
  const [lastGenerated, setLastGenerated] = useState(null);
  const [error, setError] = useState('');
  const [slow, setSlow] = useState(false);
  const [range, setRange] = useState({ from: '', to: '' });
  const [recent, setRecent] = useState([]);
  const startedAt = useRef(0);

  // Load the most recent exports (shown as "last generated" and the recent list).
  const refreshLast = useCallback(async () => {
    try {
      const jobs = await listExports(5);
      setRecent(jobs.filter((j) => j.status === 'ready'));
      setLastGenerated(jobs.find((j) => j.status === 'ready')?.generated_at ?? null);
    } catch { /* the timestamp is a convenience */ }
  }, []);
  // Start the first load from a callback, not synchronously inside the effect (react-hooks lint rule).
  useEffect(() => { void Promise.resolve().then(refreshLast); }, [refreshLast]);

  const download = (url) => {
    const a = document.createElement('a');
    a.href = url; // server answers with a 302 to a 5-minute signed URL and a download file name
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // Export finished: download the file and refresh the recent list.
  const finish = useCallback(async (job) => {
    setPhase('idle');
    setJobId(null);
    setSlow(false);
    if (job.status === 'ready') {
      download(job.download_url);
      await refreshLast();
    }
  }, [refreshLast]);

  // "Generate": start a job for the chosen dates; polling below takes over.
  const start = async () => {
    setError('');
    setPhase('generating');
    setSlow(false);
    startedAt.current = Date.now();
    try {
      const job = await startManifestExport(range);
      if (job.status === 'ready') return finish(job); // synchronous fallback finished inside the request
      if (job.status === 'failed') throw new Error('The export could not be generated.');
      setJobId(job.id ?? job.export_id);
    } catch (err) {
      setPhase('error');
      setError(err.message);
    }
  };

  // While a job is running, ask the server for its status every second.
  usePolling(async () => {
    const job = await getExport(jobId);
    if (job.status === 'ready') await finish(job);
    else if (job.status === 'failed') {
      setPhase('error');
      setJobId(null);
      setError('The export could not be generated. Try again in a moment.');
    } else if (Date.now() - startedAt.current > SLOW_AFTER_MS) setSlow(true);
  }, { intervalMs: POLL_MS, enabled: phase === 'generating' && jobId != null });

  const generating = phase === 'generating';
  return (
    <section className="gp-page">
      <header>
        <h1>Travel manifest</h1>
        <p className="hint">Who is away on approved trips, by housing block, and when they leave and come back. The Excel file has four sheets:
          {' '}<strong>Students leaving</strong> and <strong>Students returning</strong> (each student with their housing block), <strong>By time</strong> (how many
          leave or come back at each date and time, per block) and <strong>All legs</strong> (every journey, with reported delays).</p>
      </header>

      <TravelSummary />

      <article className="gp-box export-settings">
        <h3>Settings</h3>
        <div className="two-cols">
          <label>Departures from<input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /></label>
          <label>Departures until<input type="date" value={range.to} min={range.from || undefined} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></label>
        </div>
        <p className="hint">Leave both empty to include every approved trip.</p>
      <button type="button" className="tk-btn tk-btn--primary tk-btn--large" onClick={start} disabled={generating} aria-busy={generating}>
        {generating && <span className="tk-spinner" aria-hidden="true" />}
        {generating ? 'Generating…' : 'Export Excel Manifest'}
      </button>

      <div role="status" aria-live="polite">
        {generating && slow && <p className="tk-notice">Taking longer than usual. The file will download as soon as it is ready.</p>}
      </div>
      {phase === 'error' && <p className="tk-error" role="alert">{error}</p>}

      </article>

      <article className="gp-box">
        <h3>Recent exports</h3>
        {recent.length === 0 ? <p className="hint">Last generated: {lastGenerated ? formatDateTimeIST(lastGenerated) : 'not yet'}</p> : (
          <ul className="gp-links">
            {recent.map((j) => (
              <li key={j.id}>
                <a href={j.download_url}>{formatDateTimeIST(j.generated_at)}</a>
                <span className="hint"> · {j.from_date || j.to_date ? `departures ${showDay(j.from_date) ?? 'start'} to ${showDay(j.to_date) ?? 'end'}` : 'all approved trips'}</span>
              </li>
            ))}
          </ul>
        )}
      </article>
    </section>
  );
}
