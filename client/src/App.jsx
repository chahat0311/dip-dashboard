// FILE: client/src/App.jsx  (top of the React app: sign-in state, menu, and which page shows for which URL)
// Data: GET /api/v1/me (api.js) tells us who is signed in, their role and group.
// Flow: loading -> not signed in = LoginPage.jsx -> signed in = Shell (top bar + menu) + the page for the URL.
// Menus and routes differ per role (rep / committee / head); the server still checks every request.

// Top-level routing by path. Kept tiny on purpose (no router library yet):
//   /health          T2 walking skeleton
//   /account-error   S7.1 refused sign-in
//   anything else    Login if signed out; otherwise the portal for the user's role
import { useCallback, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from './api.js';
import { apiBaseUrl, describeHealth, fetchHealth } from './health.js';
import { AccountErrorPage, LoginPage } from './LoginPage.jsx';
import ItineraryPage from './ItineraryPage.jsx';
import TicketsPage from './pages/rep/TicketsPage.jsx';
import TicketVerificationPage from './pages/committee/TicketVerificationPage.jsx';
import ManifestPage from './pages/manifest/ManifestPage.jsx';
import TrackingMap from './pages/committee/TrackingMap.jsx';
import NotificationBell from './components/notifications/NotificationBell.jsx';
import PastProjectsPage from './pages/past-projects/PastProjectsPage.jsx';
import flameLogo from './assets/flame-logo.png';
import BackButton from './components/ui/BackButton.jsx';
import PlacesPage from './pages/PlacesPage.jsx';
import HomePage from './pages/HomePage.jsx';
import GroupsPage from './pages/groups/GroupsPage.jsx';
import GroupDetailPage from './pages/groups/GroupDetailPage.jsx';
import AccessLogPage from './pages/AccessLogPage.jsx';

// T2 walking skeleton (kept at /health).
function HealthPage() {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  // Ask the API's /health route; runs again each time "Check again" bumps `attempt`.
  // `cancelled` stops a late answer from updating the page after it has gone.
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
// The map lives on the Home page (and opens full-size from "Show on map"), so it is not a menu item.
const HOME = ['/home', 'Home'];
const STAFF_NAV = [HOME, ['/groups', 'Groups'], ['/committee/tickets', 'Tickets'], ['/places', 'Places'], ['/past-projects', 'Past projects']];
const NAV = {
  rep: [HOME, ['/my-group', 'My group'], ['/rep/itinerary', 'Itinerary'], ['/rep/tickets', 'Tickets'], ['/places', 'Places'], ['/past-projects', 'Past projects']],
  committee: STAFF_NAV,
  head: [...STAFF_NAV, ['/manifest', 'Travel manifest'], ['/access-log', 'Access log']],
};
const STAFF = ['committee', 'head'];

const ROLE_LABELS = {
  rep: 'Group Rep', committee: 'Committee member', head: 'Head of DIP',
};

// Page frame for signed-in users: logo, scope label, role menu, name, notification bell, sign out.
function Shell({ user, onSignOut, children }) {
  const { pathname } = useLocation();
  const scope = user.role === 'rep' ? `${user.group.code} workspace`
    : user.role === 'head' ? 'All groups'
      : 'Assigned groups only';
  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/home" className="brand" aria-label="DIP Dashboard home">
          <span className="logo-plate"><img src={flameLogo} alt="FLAME University" /></span>
          <strong>DIP Dashboard</strong>
        </NavLink>
        <span className="scope">{scope}</span>
        <nav className="nav">
          {(NAV[user.role] || []).map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
        </nav>
        <span className="who">{user.name} · {ROLE_LABELS[user.role]}</span>
        <NotificationBell />
        <button type="button" onClick={onSignOut}>Sign out</button>
      </header>
      <main className="page wide-page">
        {pathname !== '/home' && <BackButton fallback="/home" />}
        {children}
      </main>
    </div>
  );
}

export default function App() {
  const path = window.location.pathname;
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out
  const [expired, setExpired] = useState(false);

  // Who am I? Success -> store the user; any error (401) -> signed out.
  const loadMe = useCallback(() => {
    api.me().then((u) => { setExpired(false); setUser(u); }).catch(() => setUser(null));
  }, []);

  useEffect(() => {
    if (path !== '/health' && path !== '/account-error') loadMe();
  }, [path, loadMe]);

  const onExpired = useCallback(() => { setExpired(true); setUser(null); }, []);

  // Any API call that answers 401 while signed in means the session ran out: back to the sign-in page.
  useEffect(() => {
    const onAnyExpired = () => setUser((u) => { if (u) setExpired(true); return u ? null : u; });
    window.addEventListener('dip:session-expired', onAnyExpired);
    return () => window.removeEventListener('dip:session-expired', onAnyExpired);
  }, []);

  async function signOut() {
    await api.logout().catch(() => {});
    setExpired(false);
    setUser(null);
  }

  // Pick what to render: special pages first, then loading, then login, then the signed-in app.
  if (path === '/health') return <HealthPage />;
  if (path === '/account-error') {
    return <AccountErrorPage reason={new URLSearchParams(window.location.search).get('reason')} />;
  }
  if (user === undefined) return <p className="hint center">Loading…</p>;
  if (!user) return <LoginPage expired={expired} onSignedIn={loadMe} />;

  // Routes per role. Only routes listed for the user's role exist; anything else redirects to their first page.
  return (
    <Shell user={user} onSignOut={signOut}>
      <Routes>
        {user.role === 'rep' && (
          <>
            <Route path="/rep/itinerary" element={<ItineraryPage user={user} onExpired={onExpired} />} />
            <Route path="/rep/tickets" element={<TicketsPage />} />
            <Route path="/my-group" element={<GroupDetailPage user={user} groupId={user.group_id} />} />
          </>
        )}
        {STAFF.includes(user.role) && (
          <>
            <Route path="/committee/tracking" element={<TrackingMap />} />
            <Route path="/committee/tickets" element={<TicketVerificationPage />} />
            <Route path="/groups" element={<GroupsPage />} />
            <Route path="/groups/:id" element={<GroupDetailPage user={user} />} />
          </>
        )}
        {user.role === 'head' && <Route path="/manifest" element={<ManifestPage />} />}
        {user.role === 'head' && <Route path="/access-log" element={<AccessLogPage />} />}
        <Route path="/past-projects" element={<PastProjectsPage />} />
        <Route path="/places" element={<PlacesPage user={user} />} />
        <Route path="/home" element={<HomePage user={user} />} />
        {/* Anything else goes to the role's first page. */}
        <Route path="*" element={<Navigate to={(NAV[user.role] || [['/']])[0][0]} replace />} />
      </Routes>
    </Shell>
  );
}
