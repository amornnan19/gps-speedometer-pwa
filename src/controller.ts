import type { SpeedAlert } from './alert.ts';
import type { Accepted, GpsError } from './gps.ts';
import { SCENE_OPACITY, SCENE_OPACITY_ALERT } from './scene.ts';
import { toKmh, type SpeedFilter, type Unit } from './speed.ts';
import type { Trip } from './trip.ts';
import type { UiError, UiView } from './ui.ts';

export const BG_NORMAL = '#000000';
export const BG_ALERT = '#8b0000';

export interface ControllerDeps {
  trip: Trip;
  filter: SpeedFilter;
  alertState: SpeedAlert;
  gps: { start(): void; stop(): void };
  wake: { supported: boolean; acquire(): Promise<void>; release(): Promise<void> };
  scene: {
    setSpeed(kmh: number): void;
    setRunning(on: boolean): void;
    setBackground(color: string): void;
    setOpacity(o: number): void;
  };
  ui: { render(v: UiView): void; showError(e: UiError | null): void; setWakeNotice(show: boolean): void };
  store: { setUnit(u: Unit): void; setLimitKmh(v: number | null): void };
  initialUnit: Unit;
  initialLimitKmh: number | null;
  env: { secureContext: boolean; hasGeolocation: boolean };
  now(): number;
  vibrate(ms: number): void;
  startTick(fn: () => void): void;
  stopTick(): void;
}

export interface Controller {
  start(): void;
  onFix(a: Accepted): void;
  onRejected(): void;
  onError(e: GpsError): void;
  toggleRun(): void;
  reset(): void;
  retry(): void;
  setUnit(u: Unit): void;
  setLimit(kmh: number | null): void;
}

export function createController(d: ControllerDeps): Controller {
  const { trip, filter, alertState, gps, wake, scene, ui, store } = d;
  let unit: Unit = d.initialUnit;
  let limitKmh: number | null = d.initialLimitKmh;
  let searching = false;
  let alertOn = false;
  let blocked = false; // unsupported or insecure: Start does nothing

  function render() {
    const snapshot = trip.snapshot(d.now());
    ui.render({ state: snapshot.state, unit, snapshot, limitKmh, alert: alertOn, searching });
    ui.setWakeNotice(!wake.supported && snapshot.state === 'running');
  }

  function setAlert(active: boolean) {
    if (active === alertOn) return;
    alertOn = active;
    scene.setBackground(active ? BG_ALERT : BG_NORMAL);
    scene.setOpacity(active ? SCENE_OPACITY_ALERT : SCENE_OPACITY);
  }

  function stopAll() {
    gps.stop();
    d.stopTick();
    void wake.release();
    scene.setRunning(false);
    scene.setSpeed(0);
  }

  function onFix(a: Accepted) {
    const filtered = filter.push(toKmh(a.speedMs));
    trip.update(filtered, a.distanceM);
    const { active, vibrate } = alertState.check(filtered, limitKmh, d.now());
    if (vibrate) d.vibrate(200);
    setAlert(active);
    searching = false;
    scene.setSpeed(filtered);
    render();
  }

  function onRejected() {
    searching = true;
    setAlert(false);
    scene.setSpeed(0);
    render();
  }

  function onError(e: GpsError) {
    if (e === 'timeout' || e === 'unavailable') {
      onRejected();
      return;
    }
    stopAll();
    if (e === 'denied') {
      trip.reset();
      filter.reset();
      alertState.reset();
      searching = false;
      setAlert(false);
      render();
      ui.showError('denied');
    } else {
      blocked = true;
      ui.showError(e);
    }
  }

  function toggleRun() {
    if (blocked) return;
    const { state } = trip.snapshot(d.now());
    if (state === 'running') {
      trip.pause(d.now());
      stopAll();
      setAlert(false);
    } else {
      trip.start(d.now());
      void wake.acquire();
      scene.setRunning(true);
      d.startTick(render);
      filter.reset();
      setAlert(false);
      gps.start();
    }
    render();
  }

  function reset() {
    stopAll();
    trip.reset();
    filter.reset();
    alertState.reset();
    searching = false;
    setAlert(false);
    render();
  }

  return {
    start() {
      // Startup: show an unusable-environment error before the user taps anything.
      if (!d.env.secureContext) onError('insecure');
      else if (!d.env.hasGeolocation) onError('unsupported');
      render();
    },
    onFix,
    onRejected,
    onError,
    toggleRun,
    reset,
    retry() {
      ui.showError(null);
      toggleRun();
    },
    setUnit(u) {
      unit = u;
      store.setUnit(u);
      render();
    },
    setLimit(kmh) {
      limitKmh = kmh;
      store.setLimitKmh(kmh);
      const cur = trip.snapshot(d.now());
      setAlert(cur.state === 'running' && !searching && limitKmh !== null && cur.currentKmh > limitKmh);
      render();
    },
  };
}
