import {
  createContext, useState, useEffect, useCallback,
} from 'react';
import * as authApi from '../api/auth';
import {
  setTokens, clearTokens, getRefreshToken, setOnAuthFailure, ensureFreshToken, REFRESH_KEY,
} from '../api/client';
import { socket, connectSocket, disconnectSocket } from '../socket/socketClient';
import { readCache, writeCache, clearCache } from '../utils/cache';

// eslint-disable-next-line react-refresh/only-export-components
export const AuthContext = createContext(null);

export default function AuthProvider({ children }) {
  // A returning user is shown from cache at once; the restore below confirms it in the background.
  const [cachedUser] = useState(() => (getRefreshToken() ? readCache('user') : null));
  const [user, setUser] = useState(cachedUser);
  const [status, setStatus] = useState(cachedUser ? 'authed' : 'loading'); // loading | authed | anon

  useEffect(() => {
    if (status === 'authed' && user) writeCache('user', user);
  }, [status, user]);

  const startSession = useCallback((me) => {
    setUser(me);
    setStatus('authed');
    connectSocket();
  }, []);

  // A fresh sign-in may be someone else, so nothing cached from before carries over.
  const applyAuth = useCallback((data) => {
    clearCache();
    setTokens(data);
    startSession(data.user);
  }, [startSession]);

  const dropSession = useCallback(() => {
    disconnectSocket();
    clearCache();
    setUser(null);
    setStatus('anon');
  }, []);

  const signOut = useCallback(async () => {
    await authApi.logout();
    dropSession();
  }, [dropSession]);

  // Account is already gone server-side, so skip the best-effort /logout call.
  const deleteAccount = useCallback(() => {
    clearTokens();
    dropSession();
  }, [dropSession]);

  const updateUser = useCallback((patch) => {
    setUser((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  // Restore the session on load: a stored refresh token mints a fresh access token via /me.
  // The client retries a cold backend's transient failures; a rejected token clears itself.
  useEffect(() => {
    let active = true;
    setOnAuthFailure(() => { if (active) dropSession(); });
    (async () => {
      if (!getRefreshToken()) { setStatus('anon'); return; }
      try {
        const { user: me } = await authApi.me();
        if (active) startSession(me);
      } catch {
        // Gave up for now; a still-stored refresh token (and cache) lets the next load recover.
        if (active) { setUser(null); setStatus('anon'); }
      }
    })();
    return () => { active = false; };
  }, [dropSession, startSession]);

  // Tabs share one refresh token, so keep them in step: signing out in one tab signs the rest
  // out, and signing in revives a tab that had dropped to anon rather than stranding it.
  useEffect(() => {
    const onStorage = async (e) => {
      if (e.key !== REFRESH_KEY) return;
      if (!e.newValue) { dropSession(); return; }
      if (status !== 'anon') return; // already signed in, or the initial restore has it covered
      try {
        const { user: me } = await authApi.me();
        startSession(me);
      } catch { /* leave this tab anon; a reload can still recover it */ }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [status, dropSession, startSession]);

  // Recover the realtime socket after idle. Browsers drop the connection when the tab sleeps,
  // and socket.io's own reconnect sends the now-expired token, which the server rejects. It
  // keeps retrying with that same dead token — so minting a fresh one is the only thing that
  // breaks the loop, and it has to happen whether or not socket.io has given up (socket.active).
  // Waiting for it to give up left live updates silently dead until a manual page reload.
  useEffect(() => {
    if (status !== 'authed') return undefined;
    let lastAttempt = 0;
    const revive = async () => {
      // Retries arrive in bursts; one refresh every few seconds is enough to unstick them.
      if (socket.connected || Date.now() - lastAttempt < 5000) return;
      lastAttempt = Date.now();
      if (await ensureFreshToken()) connectSocket();
    };
    const onVisible = () => { if (document.visibilityState === 'visible') revive(); };
    document.addEventListener('visibilitychange', onVisible);
    socket.on('connect_error', revive);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      socket.off('connect_error', revive);
    };
  }, [status]);

  const login = useCallback(async (email, password) => {
    applyAuth(await authApi.login(email, password));
  }, [applyAuth]);

  const demoLogin = useCallback(async () => {
    applyAuth(await authApi.demoLogin());
  }, [applyAuth]);

  // Registration no longer logs in — the account is unverified until the emailed link is used.
  const register = useCallback(
    (email, password, name) => authApi.register(email, password, name),
    [],
  );

  return (
    <AuthContext.Provider value={{
      user, status, login, demoLogin, register, signOut, updateUser, deleteAccount,
    }}
    >
      {children}
    </AuthContext.Provider>
  );
}
