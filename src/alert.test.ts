import { describe, expect, it } from 'vitest';
import { SpeedAlert } from './alert.ts';

describe('SpeedAlert', () => {
  it('vibrates on first activation', () => {
    const a = new SpeedAlert();
    expect(a.check(100, 90, 0)).toEqual({ active: true, vibrate: true });
  });

  it('does not vibrate again within 3 s but does at exactly 3 s', () => {
    const a = new SpeedAlert();
    a.check(100, 90, 0);
    expect(a.check(100, 90, 2999)).toEqual({ active: true, vibrate: false });
    expect(a.check(100, 90, 3000)).toEqual({ active: true, vibrate: true });
  });

  it('is inactive at exactly the threshold and with no threshold', () => {
    const a = new SpeedAlert();
    expect(a.check(90, 90, 0)).toEqual({ active: false, vibrate: false });
    expect(a.check(500, null, 0)).toEqual({ active: false, vibrate: false });
  });

  it('keeps the throttle when the alert clears and re-triggers inside 3 s', () => {
    const a = new SpeedAlert();
    expect(a.check(100, 90, 0).vibrate).toBe(true);
    expect(a.check(80, 90, 1000).active).toBe(false);
    expect(a.check(100, 90, 2000)).toEqual({ active: true, vibrate: false });
    expect(a.check(100, 90, 3000).vibrate).toBe(true);
  });

  it('reset allows an immediate vibration', () => {
    const a = new SpeedAlert();
    a.check(100, 90, 0);
    a.reset();
    expect(a.check(100, 90, 1).vibrate).toBe(true);
  });
});
