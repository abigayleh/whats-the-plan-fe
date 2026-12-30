// The last server responses, kept so a reload can draw the app instantly while fresh data
// loads. Raw API shapes (adapters build Dates, which JSON would flatten). Wiped per session.
import { getRefreshToken } from '../api/client';

const PREFIX = 'wtp_cache:';
const VERSION = 1; // bump when a cached shape changes, so old copies are ignored

export function readCache(key) {
  try {
    const { v, data } = JSON.parse(localStorage.getItem(PREFIX + key));
    return v === VERSION ? data : null;
  } catch {
    return null;
  }
}

// Only while signed in: a request still in flight at sign-out must not re-save that user's data.
export function writeCache(key, data) {
  if (!getRefreshToken()) return;
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ v: VERSION, data }));
  } catch { /* full or unavailable — the cache is only a head start */ }
}

export function clearCache() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
  } catch { /* nothing to clear */ }
}
