// Thin fetch wrapper: base URL, Bearer auth, and transparent one-shot token refresh on 401.
const BASE = import.meta.env.VITE_API_URL || 'http://localhost:4000';
export const REFRESH_KEY = 'wtp_refresh';
// A request that never settles (e.g. a connection gone stale over a long idle) would leave
// autosave stuck on "Saving…" forever, so every request is bounded by this timeout.
const REQUEST_TIMEOUT_MS = 20000;

let accessToken = null;
let onAuthFailure = null;
let refreshing = null;

export const getAccessToken = () => accessToken;
export const getRefreshToken = () => localStorage.getItem(REFRESH_KEY);
export const setOnAuthFailure = (cb) => { onAuthFailure = cb; };

export function setTokens({ accessToken: at, refreshToken: rt }) {
  accessToken = at;
  if (rt) localStorage.setItem(REFRESH_KEY, rt);
}

export function clearTokens() {
  accessToken = null;
  localStorage.removeItem(REFRESH_KEY);
}

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// fetch with a hard timeout: aborts (rejects) rather than hanging indefinitely.
function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  return fetch(url, { ...options, signal: controller.signal })
    .finally(() => clearTimeout(timer));
}

function rawFetch(path, { method = 'GET', body, auth = true } = {}) {
  // FormData sets its own multipart Content-Type (with boundary) — don't override it.
  const isForm = body instanceof FormData;
  const headers = isForm ? {} : { 'Content-Type': 'application/json' };
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  // Repeats are expanded server-side; this keeps them on the user's calendar days, not the host's.
  headers['X-Time-Zone'] = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let payload;
  if (body !== undefined) payload = isForm ? body : JSON.stringify(body);
  return fetchWithTimeout(BASE + path, { method, headers, body: payload });
}

// A cold backend (asleep after idle) can take most of a minute to wake, so a transient refresh
// failure is retried before giving up; everything waiting on the token waits on this one loop.
const REFRESH_ATTEMPTS = 4;
const RETRY_DELAY_MS = 2000;

// Marks a failure that retrying can't fix, so the loop stops at once.
const finalError = (message) => Object.assign(new Error(message), { final: true });

// Only a real server rejection (401, or no token to begin with) clears the session — a
// network error, timeout or 5xx is transient, so the refresh token is kept.
async function refreshOnce() {
  const rt = getRefreshToken();
  if (!rt) {
    clearTokens();
    if (onAuthFailure) onAuthFailure();
    throw finalError('No refresh token');
  }
  const res = await fetchWithTimeout(BASE + '/api/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: rt }),
  });
  if (res.status === 401) {
    // Another tab may have signed in while this request was in flight, replacing the token
    // we just sent. Don't tear down a session that's since been renewed elsewhere.
    if (getRefreshToken() !== rt) throw finalError('Refresh token superseded');
    clearTokens();
    if (onAuthFailure) onAuthFailure();
    throw finalError('Refresh token rejected');
  }
  if (!res.ok) throw new Error('Refresh failed');
  const data = await res.json();
  setTokens(data);
  return data.accessToken;
}

// Concurrent callers share a single in-flight refresh (including its retries).
function refreshTokens() {
  if (!refreshing) {
    refreshing = (async () => {
      for (let attempt = 1; ; attempt += 1) {
        try {
          return await refreshOnce();
        } catch (err) {
          if (err.final || attempt >= REFRESH_ATTEMPTS) throw err;
          await new Promise((resolve) => { setTimeout(resolve, RETRY_DELAY_MS); });
        }
      }
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

// Proactively mint a fresh access token (e.g. before reconnecting the socket after idle).
// Resolves true on success, false on failure — never throws, so callers can guard on it.
export async function ensureFreshToken() {
  try {
    await refreshTokens();
    return true;
  } catch {
    return false;
  }
}

// On page load the access token (memory-only) is gone, so a first request would always 401.
// Minting one up front saves that wasted round trip — costly against a cold-starting server.
async function authedFetch(path, options = {}) {
  if (options.auth !== false && !accessToken && getRefreshToken()) await refreshTokens();
  return rawFetch(path, options);
}

export async function apiFetch(path, options = {}) {
  let res = await authedFetch(path, options);
  if (res.status === 401 && options.auth !== false) {
    await refreshTokens();
    res = await rawFetch(path, options);
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error || 'Request failed', res.status, data?.code);
  return data;
}

// Files sit behind Bearer auth, so they can't be loaded via a plain <img src>.
export async function apiFetchBlob(path) {
  let res = await authedFetch(path);
  if (res.status === 401) {
    await refreshTokens();
    res = await rawFetch(path);
  }
  if (!res.ok) throw new ApiError('Request failed', res.status);
  return res.blob();
}
