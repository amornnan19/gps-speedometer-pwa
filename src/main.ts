import './style.css';
import { createController, BG_NORMAL, type Controller } from './controller.ts';
import { SpeedAlert } from './alert.ts';
import { createGps } from './gps.ts';
import { SCENE_OPACITY, createScene } from './scene.ts';
import { SpeedFilter } from './speed.ts';
import { getLimitKmh, getUnit, setLimitKmh, setUnit } from './storage.ts';
import { Trip } from './trip.ts';
import { createUi } from './ui.ts';
import { createWakeLock } from './wakelock.ts';

const FONT = 'ui-monospace, Menlo, Consolas, monospace';

const scene = createScene(document.querySelector<HTMLCanvasElement>('#scene')!, {
  background: BG_NORMAL,
  ink: '#e4e2dc',
  fontFamily: FONT,
});
scene.setOpacity(SCENE_OPACITY);

const wake = createWakeLock();
let tickId: number | undefined;
let c!: Controller;

const gps = createGps({
  onFix: (a) => c.onFix(a),
  onRejected: () => c.onRejected(),
  onError: (e) => c.onError(e),
});
const ui = createUi(document.querySelector<HTMLElement>('#app')!, {
  onToggleRun: () => c.toggleRun(),
  onReset: () => c.reset(),
  onUnit: (u) => c.setUnit(u),
  onLimit: (k) => c.setLimit(k),
  onRetry: () => c.retry(),
});

c = createController({
  trip: new Trip(),
  filter: new SpeedFilter(),
  alertState: new SpeedAlert(),
  gps,
  wake,
  scene,
  ui,
  store: { setUnit, setLimitKmh },
  initialUnit: getUnit(),
  initialLimitKmh: getLimitKmh(),
  env: { secureContext: window.isSecureContext, hasGeolocation: 'geolocation' in navigator },
  now: Date.now,
  vibrate: (ms) => navigator.vibrate?.(ms),
  startTick: (fn) => {
    tickId = window.setInterval(fn, 1000);
  },
  stopTick: () => {
    clearInterval(tickId);
    tickId = undefined;
  },
});
c.start();
