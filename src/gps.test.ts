import { describe, expect, it } from 'vitest';
import { FixGate, type Fix } from './gps.ts';

const fix = (over: Partial<Fix> = {}): Fix => ({
  lat: 0,
  lon: 0,
  speed: null,
  accuracy: 10,
  timestamp: 1_000_000,
  ...over,
});

describe('FixGate', () => {
  it('rejects accuracy above 50 m and accepts exactly 50 m', () => {
    const gate = new FixGate();
    expect(gate.evaluate(fix({ accuracy: 80 }))).toBeNull();
    expect(gate.evaluate(fix({ accuracy: 50 }))).not.toBeNull();
  });

  it('rejects a timestamp delta of 0 or less', () => {
    const gate = new FixGate();
    gate.evaluate(fix({ timestamp: 5000 }));
    expect(gate.evaluate(fix({ timestamp: 5000 }))).toBeNull();
    expect(gate.evaluate(fix({ timestamp: 4000 }))).toBeNull();
  });

  it('does not use a rejected fix as the previous one', () => {
    const gate = new FixGate();
    gate.evaluate(fix({ lat: 0, timestamp: 0 }));
    expect(gate.evaluate(fix({ lat: 1, timestamp: 5000, accuracy: 80 }))).toBeNull();
    const a = gate.evaluate(fix({ lat: 0.001, timestamp: 10_000 }));
    // Measured from the accepted fix at lat 0, 10 s ago, not from the rejected one.
    expect(a!.distanceM).toBeGreaterThan(100);
    expect(a!.distanceM).toBeLessThan(120);
  });

  it('passes a reported speed through', () => {
    const gate = new FixGate();
    expect(gate.evaluate(fix({ speed: 10 }))!.speedMs).toBe(10);
  });

  it('falls back to haversine speed when speed is null', () => {
    const gate = new FixGate();
    gate.evaluate(fix({ lat: 0, timestamp: 0 }));
    const a = gate.evaluate(fix({ lat: 0.001, timestamp: 10_000 }))!;
    expect(Math.abs(a.speedMs - 11.12) / 11.12).toBeLessThan(0.01);
  });

  it('treats a negative or non-finite speed as null', () => {
    const gate = new FixGate();
    gate.evaluate(fix({ lat: 0, timestamp: 0 }));
    const a = gate.evaluate(fix({ lat: 0.001, timestamp: 10_000, speed: -1 }))!;
    expect(a.speedMs).toBeGreaterThan(11);
    const b = gate.evaluate(fix({ lat: 0.002, timestamp: 20_000, speed: NaN }))!;
    expect(b.speedMs).toBeGreaterThan(11);
  });

  it('first fix with null speed gives 0 speed and 0 distance', () => {
    const a = new FixGate().evaluate(fix())!;
    expect(a.speedMs).toBe(0);
    expect(a.distanceM).toBe(0);
  });

  it('reset clears the previous fix', () => {
    const gate = new FixGate();
    gate.evaluate(fix({ lat: 0, timestamp: 0 }));
    gate.reset();
    const a = gate.evaluate(fix({ lat: 1, timestamp: 1 }))!;
    expect(a.distanceM).toBe(0);
    expect(a.speedMs).toBe(0);
  });
});
