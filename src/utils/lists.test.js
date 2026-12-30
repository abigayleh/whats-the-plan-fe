import { describe, it, expect } from 'vitest';
import { getDefaultListId } from './lists';

describe('getDefaultListId', () => {
  it('prefers a personal default, then any default, then the first writable list', () => {
    const sys = { id: 'sys', isSystem: true };
    const a = { id: 'a' };
    const groupDefault = { id: 'g', isDefault: true, groupId: 'grp' };
    const personalDefault = { id: 'p', isDefault: true };
    expect(getDefaultListId([sys, a, groupDefault, personalDefault])).toBe('p');
    expect(getDefaultListId([sys, a, groupDefault])).toBe('g');
    expect(getDefaultListId([sys, a])).toBe('a');
    expect(getDefaultListId([sys])).toBeUndefined();
  });
});
