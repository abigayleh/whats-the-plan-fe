import { useEffect } from 'react';
import { socket, isReconnect } from '../socket/socketClient';

// Subscribes a refresh to server events — and to reconnects as well, because anything broadcast
// while the socket was down is gone for good: a reconnect has to re-read rather than sit on
// stale data. The session's first connect is skipped: every caller already fetches on mount.
// Pass a null handler to stay unsubscribed (e.g. while logged out). `events` and `handler`
// must be stable across renders.
export default function useSocketEvents(events, handler) {
  useEffect(() => {
    if (!handler) return undefined;
    const onConnect = () => { if (isReconnect()) handler(); };
    events.forEach((name) => socket.on(name, handler));
    socket.on('connect', onConnect);
    return () => {
      events.forEach((name) => socket.off(name, handler));
      socket.off('connect', onConnect);
    };
  }, [events, handler]);
}
