import { describe, expect, it } from 'vitest';
import { KMH_PER_UNIT, MAX_DT, MAX_MULTIPLIER, advance } from './scene.ts';

describe('advance', () => {
  it('does not move at 0 km/h', () => {
    expect(advance(3.5, 0, 0.016)).toBe(3.5);
  });

  it('is monotonic in speed', () => {
    let prev = advance(0, 0, 0.016);
    for (let v = 5; v <= 200; v += 5) {
      const next = advance(0, v, 0.016);
      expect(next).toBeGreaterThanOrEqual(prev);
      prev = next;
    }
  });

  it('clamps a huge dt to MAX_DT', () => {
    expect(advance(0, 40, 10)).toBe(advance(0, 40, MAX_DT));
    expect(advance(0, 40, MAX_DT)).toBeCloseTo(MAX_DT * (40 / KMH_PER_UNIT), 12);
  });

  it('caps the speed multiplier', () => {
    const cap = KMH_PER_UNIT * MAX_MULTIPLIER;
    expect(advance(0, cap * 3, 0.016)).toBe(advance(0, cap, 0.016));
    expect(advance(0, cap, 0.016)).toBeLessThan(advance(0, cap, 0.05));
  });

  it('ignores negative speed', () => {
    expect(advance(1, -30, 0.016)).toBe(1);
  });
});
