import { describe, it, expect } from 'vitest';
import { socket, isReconnect, disconnectSocket } from './socketClient';

// The counter's own listener is the first one registered on 'connect'.
const fireConnect = () => socket.listeners('connect')[0]();

describe('isReconnect', () => {
  it('is false for the first connect of a session and true after that', () => {
    disconnectSocket();
    fireConnect();
    expect(isReconnect()).toBe(false);
    fireConnect();
    expect(isReconnect()).toBe(true);
  });

  it('starts over after a sign-out disconnect', () => {
    fireConnect();
    fireConnect();
    disconnectSocket();
    fireConnect();
    expect(isReconnect()).toBe(false);
  });
});
