// S7.1: the Login page (A2 Figure 2) and the Account error page (A2 Figure 15).
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { accountErrorMessage } from './itineraryHelpers.js';
import flameLogo from './assets/flame-logo.png';

// Logo, product name, one action (Sign in with Google), roster rule stated up front.
export function LoginPage({ expired, onSignedIn }) {
  const [config, setConfig] = useState(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.authConfig().then(setConfig).catch(() => setConfig({ google: false, devLogin: false, unreachable: true }));
  }, []);

  async function devSignIn(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.devLogin(email);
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
        {config && !config.google && !config.unreachable && (
          <p className="hint">Google sign-in is not set up on this server yet.</p>
        )}

        {config?.devLogin && (
          <form className="dev-login" onSubmit={devSignIn}>
            <p className="dev-tag">Local testing only</p>
            <label htmlFor="dev-email">Roster email</label>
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
