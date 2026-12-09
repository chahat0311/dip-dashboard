// FILE: client/src/LoginPage.jsx  (feature: sign-in screen and the "account error" screen)
// Shown by App.jsx when nobody is signed in, or at /account-error after a refused Google sign-in.
// Server: authController.js - GET /auth/config (which buttons to show), GET /auth/google/start (Google),
// POST /auth/dev-login (email login on local/demo sites). After success, App.jsx reloads /me.

// S7.1: the Login page (A2 Figure 2) and the Account error page (A2 Figure 15).
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { accountErrorMessage } from './itineraryHelpers.js';
import flameLogo from './assets/flame-logo.png';

// Logo, product name, one action (Sign in with Google), roster rule stated up front.
// One-click test accounts (from the seed), shown wherever the email login is on.
const TEST_ACCOUNTS = [
  ['Head of DIP', 'head@dip.example.test'],
  ['Committee member', 'committee1@dip.example.test'],
  ['Group rep (G01)', 'rep.g01@dip.example.test'],
];

export function LoginPage({ expired, onSignedIn }) {
  const [config, setConfig] = useState(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Ask the server which sign-in options exist; if it does not answer, say the server is unreachable.
  useEffect(() => {
    api.authConfig().then(setConfig).catch(() => setConfig({ google: false, devLogin: false, unreachable: true }));
  }, []);

  // Email login (local testing or the demo site): sign in, then let App.jsx load the user.
  async function devSignIn(e, as = email) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.devLogin(as);
      onSignedIn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="login-card">
        <img className="login-logo" src={flameLogo} alt="FLAME University" />
        <h1>DIP Dashboard</h1>
        <p className="subtitle">Discover India Project</p>
        {expired && <p className="error" role="alert">Your session expired. Please sign in again.</p>}

        {config?.google === false ? (
          <button type="button" className="primary wide" disabled>Sign in with Google</button>
        ) : (
          <a className="button primary wide" href={api.googleStartUrl}>Sign in with Google</a>
        )}
        <p className="notice">Only accounts on the DIP roster can sign in.</p>
        {config?.unreachable && <p className="error">The server is not reachable. Is the API running?</p>}
        {config && !config.google && !config.unreachable && !config.demo && (
          <p className="hint">Google sign-in is not set up on this server yet.</p>
        )}

        {config?.devLogin && (
          <form className="dev-login" onSubmit={devSignIn}>
            <p className="dev-tag">{config.demo ? 'Demo site · test accounts only' : 'Local testing only'}</p>
            <div className="demo-accounts">
              {TEST_ACCOUNTS.map(([label, address]) => (
                <button key={address} type="button" disabled={busy} onClick={(e) => devSignIn(e, address)}>{label}</button>
              ))}
            </div>
            <label htmlFor="dev-email">Or any roster email</label>
            <input
              id="dev-email" type="email" required value={email} placeholder="rep.g03@dip.example.test"
              onChange={(e) => setEmail(e.target.value)}
            />
            <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
            {error && <p className="error" role="alert">{error}</p>}
          </form>
        )}
      </div>
    </main>
  );
}

// Shown when Google sign-in works but the account is not on the roster.
export function AccountErrorPage({ reason }) {
  return (
    <main className="login">
      <div className="login-card">
        <div className="logo bad" aria-hidden="true">!</div>
        <h1>Account error</h1>
        <p className="subtitle">{accountErrorMessage(reason)}</p>
        <a className="button wide" href="/">Back to sign in</a>
      </div>
    </main>
  );
}
