// FILE: client/src/pages/AccessLogPage.jsx  (route /access-log, head only)
// Server: GET /api/v1/access-log[?status=] -> server/src/controllers/accessLog.js (table access_log).

// Access log (US7, C10): the Head of DIP sees every request the server refused (signed out, wrong role,
// or a page or record outside the user's scope). The server writes these rows; this page only reads them.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/http.js';
import { formatDateTimeIST } from '../lib/format.js';
import '../styles/groups.css';

const STATUS_LABELS = { 401: 'Not signed in', 403: 'Outside their role', 404: 'Not found or outside their groups' };
const ROLE_LABELS = { rep: 'Group Rep', committee: 'Committee member', head: 'Head of DIP' };

export default function AccessLogPage() {
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  // Reload whenever the status filter changes.
  const load = useCallback(() => api.get(`/access-log${status ? `?status=${status}` : ''}`)
    .then(setRows).catch((e) => setError(e.message)), [status]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  return (
    <section className="gp-page">
      <header>
        <h1>Access log</h1>
        <p className="hint">Requests the server refused, newest first (last 200). Hidden buttons are only cosmetic: the server checks every request.</p>
      </header>
      <div className="gp-toolbar">
        <label className="inline">Show
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All refusals</option>
            {Object.entries(STATUS_LABELS).map(([code, label]) => <option key={code} value={code}>{label} ({code})</option>)}
          </select>
        </label>
        <button type="button" onClick={load}>Refresh</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {rows === null ? <p className="hint">Loading…</p> : rows.length === 0 ? <p className="hint">Nothing refused yet.</p> : (
        <div className="dip-table-wrap">
          <table className="dip-table">
            <thead><tr><th>When</th><th>Who</th><th>Request</th><th>Result</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{formatDateTimeIST(r.at)}</td>
                  <td>{r.user_name ? <>{r.user_name}<div className="hint">{ROLE_LABELS[r.user_role] || r.user_role} · {r.user_email}</div></> : <span className="hint">Signed out</span>}</td>
                  <td><code>{r.method} {r.path}</code></td>
                  <td>{r.status && <span className="chip bad">{r.status}</span>} {STATUS_LABELS[r.status] || r.reason.replaceAll('_', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
