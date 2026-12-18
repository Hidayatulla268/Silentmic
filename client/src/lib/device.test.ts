import { beforeEach, describe, expect, it } from 'vitest';
import { getHostToken, getOrCreateDeviceId, saveHostToken } from './device';

describe('Client Device & Token Storage', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => store.set(key, val),
        removeItem: (key: string) => store.delete(key),
      },
      configurable: true,
    });
  });

  it('creates and persists a single anonymous device UUID across calls', () => {
    const first = getOrCreateDeviceId();
    const second = getOrCreateDeviceId();
    expect(first).toBe(second);
    expect(first.length).toBeGreaterThanOrEqual(16);
  });

  it('stores and retrieves host tokens case-insensitively by room code', () => {
    saveHostToken('vvit-402', 'jwt-token-xyz');
    expect(getHostToken('VVIT-402')).toBe('jwt-token-xyz');
  });
});
