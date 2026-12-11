// Judge sign-in against Amazon Cognito, straight from the browser (no SDK needed:
// InitiateAuth with USER_PASSWORD_AUTH is a public, unsigned call for an app client without a secret).
import { useEffect, useState } from 'react';

interface AuthConfig { required: boolean; region?: string; clientId?: string }
const KEY = 'fire-drill-judge';

export function storedToken(): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const { token, exp, user } = JSON.parse(raw) as { token: string; exp: number; user: string };
    void user;
    return Date.now() < exp ? token : null;
  } catch {
    return null;
  }
}

export function storedUser(): string | null {
  try { return storedToken() ? (JSON.parse(sessionStorage.getItem(KEY)!).user as string) : null; } catch { return null; }
}

/** fetch() that adds the judge's token when there is one. */
export function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = storedToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);
  return fetch(path, { ...init, headers });
}

export async function signIn(cfg: AuthConfig, username: string, password: string): Promise<void> {
  const r = await fetch(`https://cognito-idp.${cfg.region}.amazonaws.com/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AWSCognitoIdentityProviderService.InitiateAuth' },
    body: JSON.stringify({ AuthFlow: 'USER_PASSWORD_AUTH', ClientId: cfg.clientId, AuthParameters: { USERNAME: username, PASSWORD: password } }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.AuthenticationResult?.IdToken) throw new Error(body.message ?? 'Sign-in failed');
  const { IdToken, ExpiresIn } = body.AuthenticationResult as { IdToken: string; ExpiresIn: number };
  sessionStorage.setItem(KEY, JSON.stringify({ token: IdToken, exp: Date.now() + (ExpiresIn - 60) * 1000, user: username }));
  window.dispatchEvent(new Event('judge-auth'));
}

export function signOut() {
  sessionStorage.removeItem(KEY);
  window.dispatchEvent(new Event('judge-auth'));
}

export function useJudge() {
  const [cfg, setCfg] = useState<AuthConfig>({ required: false });
  const [user, setUser] = useState<string | null>(storedUser());
  useEffect(() => {
    fetch('/api/auth-config').then((r) => (r.ok ? r.json() : { required: false })).then(setCfg).catch(() => undefined);
    const on = () => setUser(storedUser());
    window.addEventListener('judge-auth', on);
    return () => window.removeEventListener('judge-auth', on);
  }, []);
  return { cfg, user, canAct: !cfg.required || Boolean(user) };
}
