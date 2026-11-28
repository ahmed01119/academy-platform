/**
 * Sign-in details e-mailed to a person whose account was created by someone else (owner decision 2026-11-28).
 *
 * The e-mail button opens `/login#email=…&password=…`. The fragment never reaches a server; the sign-in page reads it
 * once, fills the form and removes it from the address bar (and so from the history entry). After a successful
 * sign-in the temporary password is kept in memory only (never in storage) for the account page, which must be used to
 * replace it, so the person does not type it a second time.
 */

export interface EmailedCredentials {
  email: string;
  password: string;
}

/** Reads `email` and `password` from a URL fragment such as `#email=a%40b.c&password=x`; null when either is missing. */
export function readEmailedCredentials(hash: string): EmailedCredentials | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const email = params.get('email')?.trim() ?? '';
  const password = params.get('password') ?? '';
  return email && password ? { email, password } : null;
}

/** Reads the fragment of the current page, then removes it from the address bar. */
export function takeEmailedCredentialsFromLocation(): EmailedCredentials | null {
  if (typeof window === 'undefined' || !window.location.hash) return null;
  const credentials = readEmailedCredentials(window.location.hash);
  if (credentials) {
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
  }
  return credentials;
}

let temporaryPassword: string | null = null;

/** Keeps the password just used to sign in, for the forced password change that follows. */
export function rememberTemporaryPassword(password: string): void {
  temporaryPassword = password;
}

/** Returns the remembered temporary password once, then forgets it. */
export function takeTemporaryPassword(): string | null {
  const value = temporaryPassword;
  temporaryPassword = null;
  return value;
}
