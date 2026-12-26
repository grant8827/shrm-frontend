import axios from 'axios';
import { jwtDecode } from 'jwt-decode';

/**
 * The one place that renews the login and decides when it is really over.
 *
 * A renewal can fail because the login expired (the server says so) or because
 * the network or server is briefly unavailable. Only the first ends the
 * session; the second is retried, so a short outage never signs anyone out.
 */
export type RefreshResult =
  | { status: 'ok'; token: string }
  | { status: 'expired' }
  | { status: 'unavailable' };

const SESSION_KEYS = ['theracare_token', 'access_token', 'refresh_token', 'auth_token', 'user'];
const RENEW_BEFORE_EXPIRY_MS = 5 * 60 * 1000;
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000];

const rawBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || 'http://localhost:8000';
const refreshUrl = `${rawBase.replace(/\/api\/?$/, '')}/api/auth/refresh/`;

let pendingRefresh: Promise<RefreshResult> | null = null;
let renewTimer: ReturnType<typeof setTimeout> | null = null;
const expiredListeners = new Set<() => void>();

const requestRefresh = async (): Promise<RefreshResult> => {
  const refresh = localStorage.getItem('refresh_token');
  if (!refresh) return { status: 'expired' };

  try {
    const { data } = await axios.post(refreshUrl, { refresh }, { timeout: 15_000 });
    if (typeof data?.access !== 'string' || !data.access) return { status: 'unavailable' };

    // Signed out (or in as someone else) while this request was in flight.
    if (!localStorage.getItem('refresh_token')) return { status: 'expired' };

    localStorage.setItem('access_token', data.access);
    if (typeof data.refresh === 'string') localStorage.setItem('refresh_token', data.refresh);
    return { status: 'ok', token: data.access };
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    if (status === 400 || status === 401) return { status: 'expired' };
    console.warn('[Session] Could not renew login yet, will retry. Status:', status ?? 'network');
    return { status: 'unavailable' };
  }
};

/** Renews the login. Simultaneous callers share one request. */
export const refreshSession = (): Promise<RefreshResult> => {
  if (!pendingRefresh) {
    pendingRefresh = requestRefresh().finally(() => { pendingRefresh = null; });
  }
  return pendingRefresh;
};

const stopTimer = () => {
  if (renewTimer) clearTimeout(renewTimer);
  renewTimer = null;
};

const msUntilRenewal = (): number => {
  try {
    const { exp } = jwtDecode(localStorage.getItem('access_token') ?? '');
    return exp ? Math.max(exp * 1000 - Date.now() - RENEW_BEFORE_EXPIRY_MS, 0) : 0;
  } catch {
    return 0;
  }
};

const schedule = (delay: number, failures: number) => {
  stopTimer();
  renewTimer = setTimeout(async () => {
    const result = await refreshSession();
    if (result.status === 'ok') {
      // The minimum guards against a device clock that is far ahead.
      schedule(Math.max(msUntilRenewal(), 60_000), 0);
    } else if (result.status === 'expired') {
      expireSession();
    } else {
      schedule(RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)], failures + 1);
    }
  }, delay);
};

/** Start automatic renewal. Call after sign-in and after a page reload. */
export const startSessionRenewal = (): void => schedule(msUntilRenewal(), 0);

/** Forget every stored credential, so nothing half signed-in is left behind. */
export const clearSession = (): void => {
  stopTimer();
  SESSION_KEYS.forEach((key) => localStorage.removeItem(key));
};

/** The server no longer accepts this login: clear it and tell the app. */
export const expireSession = (): void => {
  clearSession();
  expiredListeners.forEach((listener) => listener());
};

export const onSessionExpired = (listener: () => void): (() => void) => {
  expiredListeners.add(listener);
  return () => { expiredListeners.delete(listener); };
};
