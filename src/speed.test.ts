import { describe, expect, it } from 'vitest';
import {
  SpeedFilter,
  applyNoiseFloor,
  ema,
  haversine,
  kmhToUnit,
  toKmh,
  toMph,
  unitToKmh,
} from './speed.ts';

describe('haversine', () => {
  it('one degree of longitude at the equator is about 111 195 m', () => {
    const d = haversine(0, 0, 0, 1);
    expect(Math.abs(d - 111195) / 111195).toBeLessThan(0.01);
  });
});

describe('conversions', () => {
  it('toKmh(10) is 36', () => expect(toKmh(10)).toBe(36));
  it('toMph(10) is about 22.37', () => expect(toMph(10)).toBeCloseTo(22.37, 2));
  it('unit conversion round-trips', () => {
    for (const v of [1, 37.5, 120, 399]) {
      expect(unitToKmh(kmhToUnit(v, 'mph'), 'mph')).toBeCloseTo(v, 9);
      expect(unitToKmh(kmhToUnit(v, 'kmh'), 'kmh')).toBe(v);
    }
  });
});

describe('noise floor', () => {
  it('drops speeds below 1.5 km/h and passes the rest', () => {
    expect(applyNoiseFloor(1.0)).toBe(0);
    expect(applyNoiseFloor(1.5)).toBe(1.5);
    expect(applyNoiseFloor(2.0)).toBe(2.0);
  });
});

describe('ema', () => {
  it('starts from the first value', () => expect(ema(null, 7)).toBe(7));
  it('a 0 -> 100 step is monotonic and never overshoots', () => {
    let v = ema(null, 0);
    for (let i = 0; i < 50; i++) {
      const next = ema(v, 100);
      expect(next).toBeGreaterThanOrEqual(v);
      expect(next).toBeLessThanOrEqual(100);
      v = next;
    }
    expect(v).toBeGreaterThan(99.99);
  });
});

describe('SpeedFilter', () => {
  it('reaches exactly 0 after a long stop', () => {
    const f = new SpeedFilter();
    for (let i = 0; i < 10; i++) f.push(80);
    let out = 80;
    for (let i = 0; i < 100; i++) out = f.push(0);
    expect(out).toBe(0);
  });

  it('converges toward a constant speed without exceeding it', () => {
    const f = new SpeedFilter();
    f.push(0);
    let prev = 0;
    for (let i = 0; i < 60; i++) {
      const out = f.push(50);
      expect(out).toBeGreaterThanOrEqual(prev);
      expect(out).toBeLessThanOrEqual(50);
      prev = out;
    }
    expect(prev).toBeGreaterThan(49.9);
  });

  it('reset forgets history', () => {
    const f = new SpeedFilter();
    f.push(100);
    f.reset();
    expect(f.push(10)).toBe(10);
  });
});
