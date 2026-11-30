// Top-level routing by path. Kept tiny on purpose (no router library yet):
//   /health          T2 walking skeleton
//   /account-error   S7.1 refused sign-in
//   anything else    Login if signed out; otherwise the portal for the user's role
import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { apiBaseUrl, describeHealth, fetchHealth } from './health.js';
import { AccountErrorPage, LoginPage } from './LoginPage.jsx';
import ItineraryPage from './ItineraryPage.jsx';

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
      {user.role === 'rep' ? (
        <ItineraryPage user={user} onExpired={onExpired} />
      ) : (
        <section className="card">
          <h2>Signed in as {ROLE_LABELS[user.role]}</h2>
          <p>Your portal pages arrive with later stories (review queue, tracking, manifest export).</p>
        </section>
      )}
    </Shell>
  );
}
