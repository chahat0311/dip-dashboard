// Top level: decides which page to show.
//   /health          T2 walking skeleton (no sign-in)
//   /account-error   S7.1 refused Google sign-in
//   anything else    the Login page if signed out, otherwise the shell (top bar + menu) and the role's pages
// The menu only shows what a role may open; the server still checks every request (US7).
import { useCallback, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { SESSION_EXPIRED } from './shared/api.js';
import BackButton from './shared/ui/BackButton.jsx';
import flameLogo from './assets/flame-logo.png';
import { logout, me } from './features/auth/auth.api.js';
import { AccountErrorPage, LoginPage } from './features/auth/LoginPage.jsx';
import HealthPage from './features/health/HealthPage.jsx';
import HomePage from './features/home/HomePage.jsx';
import GroupsPage from './features/groups/GroupsPage.jsx';
import GroupDetailPage from './features/groups/GroupDetailPage.jsx';
import ItineraryPage from './features/itinerary/ItineraryPage.jsx';
import PlacesPage from './features/places/PlacesPage.jsx';
import TicketsPage from './features/tickets/TicketsPage.jsx';
import TicketVerificationPage from './features/tickets/TicketVerificationPage.jsx';
import TrackingMap from './features/trip/TrackingMap.jsx';
import ManifestPage from './features/manifest/ManifestPage.jsx';
import PastProjectsPage from './features/past-projects/PastProjectsPage.jsx';
import AccessLogPage from './features/access-log/AccessLogPage.jsx';
import NotificationBell from './features/notifications/NotificationBell.jsx';

// Menu per role (A2: a separate portal per role). The map lives on Home, so it is not a menu item.
const HOME = ['/home', 'Home'];
const STAFF_NAV = [HOME, ['/groups', 'Groups'], ['/committee/tickets', 'Tickets'], ['/places', 'Places'], ['/past-projects', 'Past projects']];
const NAV = {
  rep: [HOME, ['/my-group', 'My group'], ['/rep/itinerary', 'Itinerary'], ['/rep/tickets', 'Tickets'], ['/places', 'Places'], ['/past-projects', 'Past projects']],
  committee: STAFF_NAV,
  head: [...STAFF_NAV, ['/manifest', 'Travel manifest'], ['/access-log', 'Access log']],
};
const STAFF = ['committee', 'head'];
const ROLE_LABELS = { rep: 'Group Rep', committee: 'Committee member', head: 'Head of DIP' };

// Top bar (logo, scope, menu, name, bell, sign out) around every signed-in page.
function Shell({ user, onSignOut, children }) {
  const { pathname } = useLocation();
  const scope = user.role === 'rep' ? `${user.group.code} workspace` : user.role === 'head' ? 'All groups' : 'Assigned groups only';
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

  const loadMe = useCallback(() => {
    me().then((u) => { setExpired(false); setUser(u); }).catch(() => setUser(null));
  }, []);

  useEffect(() => {
    if (path !== '/health' && path !== '/account-error') loadMe();
  }, [path, loadMe]);

  // Any API call that answers 401 while signed in means the session ran out: back to the sign-in page.
  useEffect(() => {
    const onExpired = () => setUser((u) => { if (u) setExpired(true); return u ? null : u; });
    window.addEventListener(SESSION_EXPIRED, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED, onExpired);
  }, []);

  async function signOut() {
    await logout().catch(() => {});
    setExpired(false);
    setUser(null);
  }

  if (path === '/health') return <HealthPage />;
  if (path === '/account-error') return <AccountErrorPage reason={new URLSearchParams(window.location.search).get('reason')} />;
  if (user === undefined) return <p className="hint center">Loading…</p>;
  if (!user) return <LoginPage expired={expired} onSignedIn={loadMe} />;

  return (
    <Shell user={user} onSignOut={signOut}>
      <Routes>
        {user.role === 'rep' && (
          <>
            <Route path="/rep/itinerary" element={<ItineraryPage user={user} />} />
            <Route path="/rep/tickets" element={<TicketsPage user={user} />} />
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
        <Route path="/past-projects" element={<PastProjectsPage user={user} />} />
        <Route path="/places" element={<PlacesPage user={user} />} />
        <Route path="/home" element={<HomePage user={user} />} />
        {/* Anything else goes to the role's first page. */}
        <Route path="*" element={<Navigate to={(NAV[user.role] || [['/']])[0][0]} replace />} />
      </Routes>
    </Shell>
  );
}
