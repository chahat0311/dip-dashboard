// FILE: client/src/pages/manifest/TravelSummary.jsx  (shown on ManifestPage.jsx)
// Server: GET /api/v1/travel-summary -> server/src/controllers/travelSummary.js + services/departures.js.

// Head's view of who is away: students per housing block, and departures and returns in time order,
// with a count per block. Data: GET /travel-summary.
import { useEffect, useState } from 'react';
import { getTravelSummary } from '../../api/groups.js';
import { formatDateTimeIST } from '../../lib/format.js';
import '../../styles/groups.css';

// A table of time slots (date/time, how many students, which groups, count per housing block).
function TimeTable({ title, rows, blocks }) {
  return (
    <article className="gp-box">
      <h3>{title}</h3>
      {rows.length === 0 ? <p className="hint">None yet.</p> : (
        <div className="dip-table-wrap">
          <table className="dip-table">
            <thead><tr><th>Date and time</th><th>Students</th><th>Groups</th>{blocks.map((b) => <th key={b}>{b}</th>)}</tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.at}><td>{formatDateTimeIST(d.at)}</td><td><strong>{d.students}</strong></td><td>{d.groups.join(', ')}</td>
                  {blocks.map((b) => <td key={b}>{d.blocks[b] ?? 0}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

export default function TravelSummary() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { getTravelSummary().then(setData).catch((e) => setError(e.message)); }, []);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="hint">Loading…</p>;
  const blocks = data.blocks.map((b) => b.block);
  return (
    <>
      <div className="gp-stats">
        <div className="gp-stat"><strong>{data.students_leaving}</strong><span>Students on approved trips</span></div>
        {data.blocks.map((b) => (
          <div key={b.block} className="gp-stat"><strong>{b.leaving} <small>/ {b.students}</small></strong><span>{b.block}: travelling / living there</span></div>
        ))}
      </div>
      <div className="home-grid">
        <TimeTable title="Leaving campus, earliest first" rows={data.departures} blocks={blocks} />
        <TimeTable title="Coming back, earliest first" rows={data.arrivals} blocks={blocks} />
      </div>
    </>
  );
}
