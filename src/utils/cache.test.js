import {
  describe, it, expect, beforeEach, vi,
} from 'vitest';
import { readCache, writeCache, clearCache } from './cache';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('wtp_refresh', 'r1');
});

describe('cache', () => {
  it('round-trips a value', () => {
    writeCache('groups', [{ id: 'g1' }]);
    expect(readCache('groups')).toEqual([{ id: 'g1' }]);
  });

  it('returns null for a missing, corrupt or old-version entry', () => {
    expect(readCache('groups')).toBeNull();
    localStorage.setItem('wtp_cache:groups', '{not json');
    expect(readCache('groups')).toBeNull();
    localStorage.setItem('wtp_cache:groups', JSON.stringify({ v: 0, data: [] }));
    expect(readCache('groups')).toBeNull();
  });

  it('clears only its own entries', () => {
    writeCache('groups', []);
    clearCache();
    expect(readCache('groups')).toBeNull();
    expect(localStorage.getItem('wtp_refresh')).toBe('r1');
  });

  it('writes nothing once signed out', () => {
    localStorage.removeItem('wtp_refresh');
    writeCache('groups', [{ id: 'g1' }]);
    expect(readCache('groups')).toBeNull();
  });

  it('swallows a failed write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => writeCache('groups', [])).not.toThrow();
  });
});
