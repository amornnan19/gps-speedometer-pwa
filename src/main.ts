import './style.css';
import { SpeedAlert } from './alert.ts';
import { createGps, type Accepted, type GpsError } from './gps.ts';
import { SCENE_OPACITY, SCENE_OPACITY_ALERT, createScene } from './scene.ts';
import { SpeedFilter, toKmh, type Unit } from './speed.ts';
import { getLimitKmh, getUnit, setLimitKmh, setUnit } from './storage.ts';
import { Trip } from './trip.ts';
import { createUi } from './ui.ts';
import { createWakeLock } from './wakelock.ts';

const BG_NORMAL = '#000000';
const BG_ALERT = '#8b0000';
const FONT = 'ui-monospace, Menlo, Consolas, monospace';

const scene = createScene(document.querySelector<HTMLCanvasElement>('#scene')!, {
  background: BG_NORMAL,
  ink: '#e4e2dc',
  fontFamily: FONT,
});
scene.setOpacity(SCENE_OPACITY);

const trip = new Trip();
const filter = new SpeedFilter();
const alertState = new SpeedAlert();
const wake = createWakeLock();
let unit: Unit = getUnit();
let limitKmh = getLimitKmh();
let searching = false;
let alertOn = false;
let blocked = false; // unsupported or insecure: Start does nothing
let tick: number | null = null;

const gps = createGps({ onFix, onRejected, onError });
const ui = createUi(document.querySelector<HTMLElement>('#app')!, {
  onToggleRun: toggleRun,
  onReset: reset,
  onUnit(u) {
    unit = u;
    setUnit(u);
    render();
  },
  onLimit(kmh) {
    limitKmh = kmh;
    setLimitKmh(kmh);
    const cur = trip.snapshot(Date.now());
    setAlert(cur.state === 'running' && !searching && limitKmh !== null && cur.currentKmh > limitKmh);
    render();
  },
  onRetry() {
    ui.showError(null);
    toggleRun();
  },
});

function render() {
  const snapshot = trip.snapshot(Date.now());
  ui.render({ state: snapshot.state, unit, snapshot, limitKmh, alert: alertOn, searching });
  ui.setWakeNotice(!wake.supported && snapshot.state === 'running');
}

function setAlert(active: boolean) {
  if (active === alertOn) return;
  alertOn = active;
  scene.setBackground(active ? BG_ALERT : BG_NORMAL);
  scene.setOpacity(active ? SCENE_OPACITY_ALERT : SCENE_OPACITY);
}

function stopTick() {
  if (tick !== null) clearInterval(tick);
  tick = null;
}

function onFix(a: Accepted) {
  const filtered = filter.push(toKmh(a.speedMs));
  trip.update(filtered, a.distanceM);
  const { active, vibrate } = alertState.check(filtered, limitKmh, Date.now());
  if (vibrate) navigator.vibrate?.(200);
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

function stopAll() {
  gps.stop();
  stopTick();
  void wake.release();
  scene.setRunning(false);
  scene.setSpeed(0);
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
  const { state } = trip.snapshot(Date.now());
  if (state === 'running') {
    trip.pause(Date.now());
    stopAll();
    setAlert(false);
  } else {
    trip.start(Date.now());
    void wake.acquire();
    scene.setRunning(true);
    tick = window.setInterval(render, 1000);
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

// Startup: show an unusable-environment error before the user taps anything.
if (!window.isSecureContext) onError('insecure');
else if (!('geolocation' in navigator)) onError('unsupported');
render();
