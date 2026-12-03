import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountUser, MeResponse } from '../types.ts';

const SESSION_KEY = 'limecircle_session_token';

export interface AuthResult {
  ok: boolean;
  /** The number holds guest deposits and has no password yet — the customer needs signup, not login. */
  unclaimed?: boolean;
  walletPkr?: number;
}

export interface AccountState {
  user: AccountUser | null;
  sessionToken: string | null;
  ready: boolean;
  busy: boolean;
  error: string | null;
  login: (phone: string, password: string) => Promise<AuthResult>;
  signup: (phone: string, password: string, displayName?: string) => Promise<AuthResult>;
  logout: () => void;
  authHeader: () => Record<string, string>;
  fetchMe: () => Promise<MeResponse | null>;
}

export function readStoredSession(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function useAccount(onUnauthorized?: () => void): AccountState {
  const unauthorizedRef = useRef(onUnauthorized);
  unauthorizedRef.current = onUnauthorized;
  const [sessionToken, setSessionToken] = useState<string | null>(readStoredSession);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const persist = useCallback((token: string | null, nextUser: AccountUser | null) => {
    setSessionToken(token);
    setUser(nextUser);
    try {
      if (token) localStorage.setItem(SESSION_KEY, token);
      else localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const authHeader = useCallback(
    (): Record<string, string> => (sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
    [sessionToken]
  );

  const fetchMe = useCallback(async (): Promise<MeResponse | null> => {
    if (!sessionToken) return null;
    try {
      const res = await fetch('/api/me', { headers: { Authorization: `Bearer ${sessionToken}` } });
      if (res.status === 401 || res.status === 403) {
        persist(null, null);
        unauthorizedRef.current?.();
        return null;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as MeResponse;
      setUser(data.user);
      return data;
    } catch {
      return null;
    }
  }, [sessionToken, persist]);

  const submit = useCallback(
    async (path: string, phone: string, password: string, displayName?: string): Promise<AuthResult> => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone, password, displayName }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data?.error || 'Something went wrong. Try again.');
          return { ok: false, unclaimed: Boolean(data?.unclaimed) };
        }
        persist(data.token as string, data.user as AccountUser);
        return { ok: true, walletPkr: typeof data.walletPkr === 'number' ? data.walletPkr : undefined };
      } catch {
        setError('Network error. Check your connection and try again.');
        return { ok: false };
      } finally {
        setBusy(false);
      }
    },
    [persist]
  );

  const login = useCallback(
    (phone: string, password: string) => submit('/api/auth/login', phone, password),
    [submit]
  );

  const signup = useCallback(
    (phone: string, password: string, displayName?: string) =>
      submit('/api/auth/signup', phone, password, displayName),
    [submit]
  );

  const logout = useCallback(() => persist(null, null), [persist]);

  useEffect(() => {
    let cancelled = false;
    if (!sessionToken) {
      setReady(true);
      return;
    }
    void fetchMe().then((data) => {
      if (!cancelled) setReady(true);
      if (!cancelled && data) setUser(data.user);
    });
    return () => {
      cancelled = true;
    };
  }, [sessionToken, fetchMe]);

  return { user, sessionToken, ready, busy, error, login, signup, logout, authHeader, fetchMe };
}
