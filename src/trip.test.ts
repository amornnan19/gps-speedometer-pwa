import { describe, expect, it } from 'vitest';
import { Trip } from './trip.ts';

describe('Trip', () => {
  it('pausing freezes elapsed time', () => {
    const t = new Trip();
    t.start(0);
    t.pause(10_000);
    expect(t.snapshot(20_000).elapsedMs).toBe(10_000);
    expect(t.snapshot(99_000).elapsedMs).toBe(10_000);
    expect(t.snapshot(20_000).state).toBe('paused');
  });

  it('average speed uses running time only', () => {
    const t = new Trip();
    t.start(0);
    t.update(36, 100);
    t.pause(10_000); // 10 s running
    t.start(110_000); // 100 s paused gap
    t.update(36, 100);
    const s = t.snapshot(120_000); // 10 s more running -> 20 s total
    expect(s.elapsedMs).toBe(20_000);
    expect(s.distanceM).toBe(200);
    // 0.2 km in 20 s = 36 km/h
    expect(s.avgKmh).toBeCloseTo(36, 9);
  });

  it('resuming clears the stale speed from before the pause', () => {
    const t = new Trip();
    t.start(0);
    t.update(80, 100);
    t.pause(10_000);
    expect(t.snapshot(11_000).currentKmh).toBe(80); // frozen while paused
    t.start(20_000);
    expect(t.snapshot(20_000).currentKmh).toBe(0);
    expect(t.snapshot(20_000).maxKmh).toBe(80); // max survives the resume
  });

  it('does not add distance while the filtered speed is 0', () => {
    const t = new Trip();
    t.start(0);
    t.update(0, 50);
    expect(t.snapshot(1000).distanceM).toBe(0);
    t.update(10, 50);
    expect(t.snapshot(1000).distanceM).toBe(50);
  });

  it('ignores updates unless running', () => {
    const t = new Trip();
    t.update(50, 100);
    expect(t.snapshot(0).distanceM).toBe(0);
    t.start(0);
    t.update(20, 10);
    t.pause(1000);
    t.update(90, 500);
    const s = t.snapshot(2000);
    expect(s.distanceM).toBe(10);
    expect(s.maxKmh).toBe(20);
    expect(s.currentKmh).toBe(20);
  });

  it('max tracks the highest filtered value', () => {
    const t = new Trip();
    t.start(0);
    t.update(30, 1);
    t.update(80, 1);
    t.update(40, 1);
    expect(t.snapshot(1000).maxKmh).toBe(80);
    expect(t.snapshot(1000).currentKmh).toBe(40);
  });

  it('reset zeroes everything and returns to idle', () => {
    const t = new Trip();
    t.start(0);
    t.update(50, 100);
    t.pause(5000);
    t.reset();
    expect(t.snapshot(9000)).toEqual({
      state: 'idle',
      currentKmh: 0,
      maxKmh: 0,
      avgKmh: 0,
      distanceM: 0,
      elapsedMs: 0,
    });
  });
});
