// S7.4 (US7) Head of DIP: geotag retention. A1: geotag data is kept from February to April and purged
// automatically in May. This page shows when the next automatic purge is, what a purge now would delete,
// and every past purge (A3 RetentionRun). The server enforces Head-only access.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { formatDateTimeIST } from '../../lib/format.js';
import { describePreview, describeRun } from '../../retentionHelpers.js';
import '../../styles/tracking.css';

export default function RetentionPage() {
  const [preview, setPreview] = useState(null);
  const [runs, setRuns] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [purging, setPurging] = useState(false);
  const [done, setDone] = useState('');

  const load = useCallback(async () => {
    try {
      const [p, r] = await Promise.all([api.geotagPurgePreview(), api.retentionRuns()]);
      setPreview(p);
      setRuns(r);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoaded(true);
    }
  }, []);
  // Start the first load from a callback, not synchronously inside the effect (react-hooks lint rule).
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  async function purgeNow() {
    setPurging(true);
    setError('');
    setDone('');
    try {
      const run = await api.purgeGeotagsNow();
      setDone(run.status === 'done' ? `Purge finished: ${describeRun(run).result}.` : describeRun(run).result);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setPurging(false);
      setConfirming(false);
    }
  }

  return (
    <section className="dip-page">
      <h2>Data retention</h2>
      <p className="dip-hint">
        Geotags (check-in locations and their photos) are kept from February to April and deleted automatically
        in May. Delay reports, itineraries and tickets are not affected.
      </p>

      <div aria-live="polite">
        {error && <div className="dip-notice error">{error}</div>}
        {done && <div className="dip-notice success">{done}</div>}
      </div>

      {preview && (
        <div className="card status-card">
          <dl>
            <dt>Next automatic purge</dt>
            <dd>{formatDateTimeIST(preview.next_scheduled)}</dd>
            <dt>Geotags a purge would delete now</dt>
            <dd>{preview.checkins}</dd>
          </dl>
          <p className="hint">{describePreview(preview)}</p>
          {!confirming ? (
            <button type="button" onClick={() => setConfirming(true)} disabled={purging || preview.checkins === 0}>
              Purge geotags now
            </button>
          ) : (
            <div role="group" aria-label="Confirm purge">
              <p className="error">This cannot be undone. Delete {preview.checkins} geotag{preview.checkins === 1 ? '' : 's'}?</p>
              <button type="button" className="primary" onClick={purgeNow} disabled={purging} aria-busy={purging}>
                {purging ? 'Deleting…' : 'Yes, delete them'}
              </button>{' '}
              <button type="button" onClick={() => setConfirming(false)} disabled={purging}>Cancel</button>
            </div>
          )}
        </div>
      )}

      <h3>Past purges</h3>
      <div className="dip-table-wrap">
        <table className="dip-table">
          <thead><tr><th>Started</th><th>By</th><th>Result</th></tr></thead>
          <tbody>
            {runs.map((run) => {
              const row = describeRun(run);
              return (
                <tr key={run.id} className={row.tone === 'alert' ? 'dip-row-alert' : ''}>
                  <td>{row.when}</td>
                  <td>{row.who}</td>
                  <td>{row.result}</td>
                </tr>
              );
            })}
            {loaded && runs.length === 0 && !error && <tr><td colSpan={3}>No purges have run yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
