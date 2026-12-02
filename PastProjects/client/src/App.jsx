// Top-level routing by path. Kept tiny on purpose (no router library yet):
//   /health          T2 walking skeleton
//   /account-error   S7.1 refused sign-in
//   anything else    Login if signed out; otherwise the portal for the user's role
import { useCallback, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api } from './api.js';
import { apiBaseUrl, describeHealth, fetchHealth } from './health.js';
import { AccountErrorPage, LoginPage } from './LoginPage.jsx';
import ItineraryPage from './ItineraryPage.jsx';
import TicketsPage from './pages/rep/TicketsPage.jsx';
import TicketVerificationPage from './pages/committee/TicketVerificationPage.jsx';
import ExportPage from './pages/warden/ExportPage.jsx';
import TrackingMap from './pages/committee/TrackingMap.jsx';
import PastProjectsPage from './pages/past-projects/PastProjectsPage.jsx';

// T2 walking skeleton (kept at /health).
function HealthPage() {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchHealth()
      .catch((err) => ({ error: err.message }))
      .then((r) => {
        if (!cancelled) setResult(r);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const checkAgain = () => {
    setResult(null);
    setAttempt((n) => n + 1);
  };

  const view = describeHealth(result);

  return (
    <main className="page">
      <h1>DIP Dashboard</h1>
      <p className="subtitle">Walking skeleton: React → Express /health → PostgreSQL</p>

      <section className={`card ${view.tone}`} aria-live="polite">
        <h2>{view.label}</h2>
        <dl>
          <dt>API</dt>
          <dd><code>{apiBaseUrl()}/health</code></dd>
          {result?.httpStatus !== undefined && (<><dt>HTTP status</dt><dd>{result.httpStatus}</dd></>)}
          {result?.dbTime && (<><dt>Database time</dt><dd>{new Date(result.dbTime).toLocaleString()}</dd></>)}
          {result?.latencyMs !== undefined && (<><dt>DB round trip</dt><dd>{result.latencyMs} ms</dd></>)}
          {result?.error && (<><dt>Error</dt><dd>{result.error}</dd></>)}
        </dl>
        <button type="button" onClick={checkAgain}>Check again</button>
      </section>
    </main>
  );
}

// Pages each role can open (A2: separate portals per role). The server still checks every request.
const NAV = {
  rep: [['/rep/itinerary', 'Itinerary'], ['/rep/tickets', 'Tickets'], ['/past-projects', 'Past projects']],
  committee: [['/committee/tracking', 'Tracking'], ['/committee/tickets', 'Tickets'], ['/past-projects', 'Past projects']],
  fellow: [['/committee/tracking', 'Tracking'], ['/committee/tickets', 'Tickets'], ['/past-projects', 'Past projects']],
  head: [['/committee/tracking', 'Tracking'], ['/committee/tickets', 'Tickets'], ['/warden/export', 'Manifest export'], ['/past-projects', 'Past projects']],
  warden: [['/warden/export', 'Manifest export']],
};

const ROLE_LABELS = {
  rep: 'Group Rep', committee: 'Committee member', fellow: 'DIP Fellow', head: 'Head of DIP', warden: 'Warden',
};

function Shell({ user, onSignOut, children }) {
  const scope = user.role === 'rep' ? `${user.group.code} workspace`
    : user.role === 'head' ? 'All groups'
      : user.role === 'warden' ? 'Approved itineraries only' : 'Assigned groups only';
  return (
    <div className="shell">
      <header className="topbar">
        <strong>DIP Dashboard</strong>
        <span className="scope">{scope}</span>
        <nav className="nav">
          {(NAV[user.role] || []).map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
        </nav>
        <span className="who">{user.name} · {ROLE_LABELS[user.role]}</span>
        <button type="button" onClick={onSignOut}>Sign out</button>
      </header>
      <main className="page wide-page">{children}</main>
    </div>
  );
}

export default function App() {
  const path = window.location.pathname;
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out
  const [expired, setExpired] = useState(false);

  const loadMe = useCallback(() => {
    api.me().then((u) => { setExpired(false); setUser(u); }).catch(() => setUser(null));
  }, []);

  useEffect(() => {
    if (path !== '/health' && path !== '/account-error') loadMe();
  }, [path, loadMe]);

  const onExpired = useCallback(() => { setExpired(true); setUser(null); }, []);

  async function signOut() {
    await api.logout().catch(() => {});
    setExpired(false);
    setUser(null);
  }

  if (path === '/health') return <HealthPage />;
  if (path === '/account-error') {
    return <AccountErrorPage reason={new URLSearchParams(window.location.search).get('reason')} />;
  }
  if (user === undefined) return <p className="hint center">Loading…</p>;
  if (!user) return <LoginPage expired={expired} onSignedIn={loadMe} />;

  return (
    <Shell user={user} onSignOut={signOut}>
      <Routes>
        {user.role === 'rep' && (
          <>
            <Route path="/rep/itinerary" element={<ItineraryPage user={user} onExpired={onExpired} />} />
            <Route path="/rep/tickets" element={<TicketsPage />} />
          </>
        )}
        {['committee', 'fellow', 'head'].includes(user.role) && (
          <>
            <Route path="/committee/tracking" element={<TrackingMap />} />
            <Route path="/committee/tickets" element={<TicketVerificationPage />} />
          </>
        )}
        {['warden', 'head'].includes(user.role) && <Route path="/warden/export" element={<ExportPage />} />}
        {user.role !== 'warden' && <Route path="/past-projects" element={<PastProjectsPage />} />}
        {/* Anything else goes to the role's first page. */}
        <Route path="*" element={<Navigate to={(NAV[user.role] || [['/']])[0][0]} replace />} />
      </Routes>
    </Shell>
  );
}
