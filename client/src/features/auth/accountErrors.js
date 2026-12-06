// Why a Google sign-in was refused (S7.1), shown on the Account error page.
export const ACCOUNT_ERRORS = {
  not_on_roster: 'This Google account is not on the DIP roster. Sign in with your FLAME account, or ask the DIP office to add you.',
  email_not_verified: 'Google has not verified this email address, so it cannot be used to sign in.',
  invalid_state: 'The sign-in link expired or was opened twice. Please start again.',
  cancelled: 'Sign-in was cancelled.',
  google_error: 'Google sign-in did not complete. Please try again in a minute.',
  google_not_configured: 'Google sign-in is not set up on this server yet.',
};

export function accountErrorMessage(reason) {
  return ACCOUNT_ERRORS[reason] || ACCOUNT_ERRORS.not_on_roster;
}
