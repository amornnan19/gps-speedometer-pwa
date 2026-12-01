import { describe, expect, it, vi } from 'vitest';
import { SpeedAlert } from './alert.ts';
import { BG_ALERT, BG_NORMAL, createController, type ControllerDeps } from './controller.ts';
import type { Accepted } from './gps.ts';
import { SCENE_OPACITY, SCENE_OPACITY_ALERT } from './scene.ts';
import { SpeedFilter } from './speed.ts';
import { Trip } from './trip.ts';
import type { UiView } from './ui.ts';

function setup(over: Partial<ControllerDeps> = {}) {
  const clock = { now: 1_000_000 };
  const deps = {
    trip: new Trip(),
    filter: new SpeedFilter(),
    alertState: new SpeedAlert(),
    gps: { start: vi.fn(), stop: vi.fn() },
    wake: { supported: true, acquire: vi.fn(async () => {}), release: vi.fn(async () => {}) },
    scene: { setSpeed: vi.fn(), setRunning: vi.fn(), setBackground: vi.fn(), setOpacity: vi.fn() },
    ui: { render: vi.fn(), showError: vi.fn(), setWakeNotice: vi.fn() },
    store: { setUnit: vi.fn(), setLimitKmh: vi.fn() },
    initialUnit: 'kmh',
    initialLimitKmh: null,
    env: { secureContext: true, hasGeolocation: true },
    now: () => clock.now,
    vibrate: vi.fn(),
    startTick: vi.fn(),
    stopTick: vi.fn(),
    ...over,
  } as ControllerDeps;
  const c = createController(deps);
  const lastView = () => {
    const calls = (deps.ui.render as ReturnType<typeof vi.fn>).mock.calls;
    return calls[calls.length - 1][0] as UiView;
  };
  return { c, deps, clock, lastView };
}

const fixAt = (speedMs: number): Accepted => ({
  fix: { lat: 0, lon: 0, speed: speedMs, accuracy: 5, timestamp: 0 },
  speedMs,
  distanceM: speedMs,
});

describe('createController', () => {
  it('a: blocks Start when insecure or without geolocation', () => {
    const a = setup({ env: { secureContext: false, hasGeolocation: true } });
    a.c.start();
    expect(a.deps.ui.showError).toHaveBeenCalledWith('insecure');
    a.c.toggleRun();
    expect(a.deps.gps.start).not.toHaveBeenCalled();

    const b = setup({ env: { secureContext: true, hasGeolocation: false } });
    b.c.start();
    expect(b.deps.ui.showError).toHaveBeenCalledWith('unsupported');
    b.c.toggleRun();
    expect(b.deps.gps.start).not.toHaveBeenCalled();
  });

  it('b: toggleRun starts then pauses the trip', () => {
    const { c, deps, lastView } = setup();
    c.toggleRun();
    expect(lastView().state).toBe('running');
    expect(deps.wake.acquire).toHaveBeenCalledTimes(1);
    expect(deps.scene.setRunning).toHaveBeenCalledWith(true);
    expect(deps.gps.start).toHaveBeenCalledTimes(1);
    expect(deps.startTick).toHaveBeenCalledTimes(1);

    c.toggleRun();
    expect(deps.gps.stop).toHaveBeenCalledTimes(1);
    expect(deps.wake.release).toHaveBeenCalledTimes(1);
    expect(deps.scene.setRunning).toHaveBeenLastCalledWith(false);
    expect(deps.stopTick).toHaveBeenCalledTimes(1);
    expect(lastView().state).toBe('paused');
  });

  it('c: alerts above the limit, vibrates once within the throttle window', () => {
    const { c, deps, clock, lastView } = setup({ initialLimitKmh: 30 });
    c.toggleRun();
    c.onFix(fixAt(20));
    expect(deps.scene.setBackground).toHaveBeenCalledTimes(1);
    expect(deps.scene.setBackground).toHaveBeenCalledWith(BG_ALERT);
    expect(deps.scene.setOpacity).toHaveBeenCalledTimes(1);
    expect(deps.scene.setOpacity).toHaveBeenCalledWith(SCENE_OPACITY_ALERT);
    expect(deps.vibrate).toHaveBeenCalledTimes(1);
    expect(deps.vibrate).toHaveBeenCalledWith(200);
    expect(deps.scene.setSpeed).toHaveBeenLastCalledWith(72);
    expect(lastView().alert).toBe(true);

    clock.now += 1000;
    c.onFix(fixAt(20));
    expect(deps.scene.setBackground).toHaveBeenCalledTimes(1);
    expect(deps.vibrate).toHaveBeenCalledTimes(1);
  });

  it('d: pausing while alerting restores the background', () => {
    const { c, deps, lastView } = setup({ initialLimitKmh: 30 });
    c.toggleRun();
    c.onFix(fixAt(20));
    c.toggleRun();
    expect(deps.scene.setBackground).toHaveBeenLastCalledWith(BG_NORMAL);
    expect(deps.scene.setOpacity).toHaveBeenLastCalledWith(SCENE_OPACITY);
    expect(lastView().alert).toBe(false);
  });

  it('e: resuming at standstill shows 0 and does not alert', () => {
    const { c, deps, clock, lastView } = setup({ initialLimitKmh: 30 });
    c.toggleRun();
    c.onFix(fixAt(20));
    c.toggleRun();
    const vibrations = (deps.vibrate as ReturnType<typeof vi.fn>).mock.calls.length;

    clock.now += 10_000;
    c.toggleRun();
    expect(lastView().snapshot.currentKmh).toBe(0);
    c.onFix(fixAt(0));
    expect(lastView().snapshot.currentKmh).toBe(0);
    expect(lastView().alert).toBe(false);
    expect(deps.vibrate).toHaveBeenCalledTimes(vibrations);
  });

  it('f: rejected fixes and timeouts set searching until the next accepted fix', () => {
    for (const trigger of ['rejected', 'timeout'] as const) {
      const { c, deps, lastView } = setup({ initialLimitKmh: 30 });
      c.toggleRun();
      c.onFix(fixAt(20));
      expect(lastView().alert).toBe(true);
      if (trigger === 'rejected') c.onRejected();
      else c.onError('timeout');
      expect(lastView().searching).toBe(true);
      expect(lastView().alert).toBe(false);
      expect(deps.scene.setSpeed).toHaveBeenLastCalledWith(0);
      expect(deps.scene.setBackground).toHaveBeenLastCalledWith(BG_NORMAL);
      c.onFix(fixAt(20));
      expect(lastView().searching).toBe(false);
    }
  });

  it('g: denied stops and resets the trip; retry clears the error and starts again', () => {
    const { c, deps, lastView } = setup();
    c.toggleRun();
    c.onFix(fixAt(20));
    c.onError('denied');
    expect(deps.gps.stop).toHaveBeenCalled();
    expect(deps.wake.release).toHaveBeenCalled();
    expect(lastView().state).toBe('idle');
    expect(deps.ui.showError).toHaveBeenCalledWith('denied');

    const startsBefore = (deps.gps.start as ReturnType<typeof vi.fn>).mock.calls.length;
    const showError = deps.ui.showError as ReturnType<typeof vi.fn>;
    c.retry();
    expect(showError).toHaveBeenLastCalledWith(null);
    expect(deps.gps.start).toHaveBeenCalledTimes(startsBefore + 1);
    expect(lastView().state).toBe('running');
  });

  it('h: setLimit recomputes the alert only while running', () => {
    const { c, deps, lastView } = setup();
    c.toggleRun();
    c.onFix(fixAt(20));
    expect(lastView().alert).toBe(false);
    c.setLimit(30);
    expect(lastView().alert).toBe(true);
    c.setLimit(200);
    expect(lastView().alert).toBe(false);
    c.setLimit(30);
    expect(lastView().alert).toBe(true);
    c.setLimit(null);
    expect(lastView().alert).toBe(false);
    expect(deps.store.setLimitKmh).toHaveBeenNthCalledWith(1, 30);
    expect(deps.store.setLimitKmh).toHaveBeenNthCalledWith(2, 200);
    expect(deps.store.setLimitKmh).toHaveBeenNthCalledWith(3, 30);
    expect(deps.store.setLimitKmh).toHaveBeenNthCalledWith(4, null);

    c.toggleRun(); // paused
    c.setLimit(30);
    expect(lastView().alert).toBe(false);

    const idle = setup();
    idle.c.setLimit(30);
    expect(idle.lastView().alert).toBe(false);
    expect(idle.deps.scene.setBackground).not.toHaveBeenCalled();
  });

  it('i: setUnit stores and renders the unit', () => {
    const { c, deps, lastView } = setup();
    c.setUnit('mph');
    expect(deps.store.setUnit).toHaveBeenCalledWith('mph');
    expect(lastView().unit).toBe('mph');
  });

  it('j: reset while running and alerting returns to a clean idle', () => {
    const { c, deps, lastView } = setup({ initialLimitKmh: 30 });
    c.toggleRun();
    c.onFix(fixAt(20));
    expect(lastView().alert).toBe(true);
    c.reset();
    expect(lastView().state).toBe('idle');
    expect(deps.stopTick).toHaveBeenCalled();
    expect(deps.scene.setBackground).toHaveBeenLastCalledWith(BG_NORMAL);
    expect(lastView().alert).toBe(false);

    c.toggleRun();
    c.onRejected();
    expect(lastView().searching).toBe(true);
    c.reset();
    expect(lastView().searching).toBe(false);
  });

  it('k: changing the limit during a GPS dropout does not turn the alert on at the stale speed', () => {
    const { c, deps, lastView } = setup({ initialLimitKmh: 30 });
    c.toggleRun();
    c.onFix(fixAt(20)); // 72 km/h, alert on
    c.onRejected(); // dropout: the trip still holds the stale 72
    expect(lastView().searching).toBe(true);
    expect(lastView().alert).toBe(false);
    c.setLimit(25);
    expect(lastView().alert).toBe(false);
    expect(deps.scene.setBackground).toHaveBeenLastCalledWith(BG_NORMAL);
  });

  it('l: reset and a denied permission restart the vibration throttle', () => {
    const { c, deps, clock } = setup({ initialLimitKmh: 30 });
    c.toggleRun();
    c.onFix(fixAt(20));
    expect(deps.vibrate).toHaveBeenCalledTimes(1);

    clock.now += 1000; // inside the 3 s throttle window
    c.reset();
    c.toggleRun();
    c.onFix(fixAt(20));
    expect(deps.vibrate).toHaveBeenCalledTimes(2);

    clock.now += 1000;
    c.onError('denied');
    c.retry();
    c.onFix(fixAt(20));
    expect(deps.vibrate).toHaveBeenCalledTimes(3);
  });
});
