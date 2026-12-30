import { io } from 'socket.io-client';
import { getAccessToken } from '../api/client';

const SOCKET_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000';

// auth as a callback → the current access token is read on every (re)connection.
export const socket = io(SOCKET_URL, {
  autoConnect: false,
  auth: (cb) => cb({ token: getAccessToken() }),
});

// Registered at import, so it runs before any other 'connect' listener sees the event.
let connects = 0;
socket.on('connect', () => { connects += 1; });

// The first connect of a session lands alongside every hook's own mount fetch, so only
// later ones (after a drop or sleep) need a re-read.
export const isReconnect = () => connects > 1;

export function connectSocket() {
  if (!socket.connected) socket.connect();
}

export function disconnectSocket() {
  connects = 0;
  if (socket.connected) socket.disconnect();
}
