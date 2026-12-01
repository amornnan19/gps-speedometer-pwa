import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLimitKmh, getUnit, setLimitKmh, setUnit } from './storage.ts';

function stubStorage(): Map<string, string> {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  });
  return data;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('storage unit', () => {
  it('defaults to kmh, round-trips mph, and treats any other stored value as kmh', () => {
    const data = stubStorage();
    expect(getUnit()).toBe('kmh');
    setUnit('mph');
    expect(getUnit()).toBe('mph');
    data.set('speedo.unit', 'MPH');
    expect(getUnit()).toBe('kmh');
  });
});

describe('storage limit', () => {
  it('parses a stored limit and rejects non-numeric, zero and negative values', () => {
    const data = stubStorage();
    expect(getLimitKmh()).toBeNull();
    setLimitKmh(40);
    expect(getLimitKmh()).toBe(40);
    setLimitKmh(null);
    expect(data.has('speedo.limitKmh')).toBe(false);
    expect(getLimitKmh()).toBeNull();
    for (const raw of ['abc', '0', '-5']) {
      data.set('speedo.limitKmh', raw);
      expect(getLimitKmh()).toBeNull();
    }
  });
});

describe('storage when localStorage throws', () => {
  it('reads fall back to defaults and writes do not throw', () => {
    const broken = () => {
      throw new Error('SecurityError: storage disabled');
    };
    vi.stubGlobal('localStorage', { getItem: broken, setItem: broken, removeItem: broken });
    expect(getUnit()).toBe('kmh');
    expect(getLimitKmh()).toBeNull();
    expect(() => setUnit('mph')).not.toThrow();
    expect(() => setLimitKmh(40)).not.toThrow();
    expect(() => setLimitKmh(null)).not.toThrow();
  });
});
