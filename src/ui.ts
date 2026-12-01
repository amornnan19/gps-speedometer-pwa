import { kmToUnitDistance, kmhToUnit, unitToKmh, type Unit } from './speed.ts';
import type { TripSnapshot, TripState } from './trip.ts';

export interface UiHandlers {
  onToggleRun(): void;
  onReset(): void;
  onUnit(u: Unit): void;
  onLimit(kmh: number | null): void;
  onRetry(): void;
}

export interface UiView {
  state: TripState;
  unit: Unit;
  snapshot: TripSnapshot;
  limitKmh: number | null;
  alert: boolean;
  searching: boolean;
}

export type UiError = 'denied' | 'unsupported' | 'insecure';

const LIVE_INTERVAL_MS = 5000;

const UNIT_LABEL: Record<Unit, string> = { kmh: 'km/h', mph: 'mph' };
const RUN_LABEL: Record<TripState, string> = { idle: 'Start', running: 'Pause', paused: 'Resume' };

const GEAR_SVG =
  '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
  '<circle cx="12" cy="12" r="3"/>' +
  '<path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>' +
  '</svg>';

const TEMPLATE = `
<main class="app">
  <header class="top">
    <div class="unit-toggle" role="group" aria-label="Speed unit">
      <button type="button" data-unit="kmh">km/h</button>
      <button type="button" data-unit="mph">mph</button>
    </div>
    <button type="button" class="gear" aria-label="Speed limit" aria-expanded="false" aria-controls="limit-panel">${GEAR_SVG}</button>
  </header>
  <div class="limit-panel" id="limit-panel" hidden>
    <label for="limit-input" data-role="limit-label">Speed limit (km/h)</label>
    <input id="limit-input" type="number" inputmode="numeric" min="1" max="400" placeholder="Off">
  </div>
  <div class="banner" role="status" hidden>Searching for GPS…</div>
  <section class="readout">
    <div class="speed" data-role="speed">--</div>
    <div class="speed-unit" data-role="speed-unit">km/h</div>
  </section>
  <section class="stats">
    <div><span class="stat-label">MAX</span><span class="stat-value" data-role="max">0</span></div>
    <div><span class="stat-label">AVG</span><span class="stat-value" data-role="avg">0</span></div>
    <div><span class="stat-label">DIST</span><span class="stat-value" data-role="dist">0.0 km</span></div>
    <div><span class="stat-label">TIME</span><span class="stat-value" data-role="time">00:00:00</span></div>
  </section>
  <section class="controls">
    <button type="button" class="btn primary" data-role="run">Start</button>
    <button type="button" class="btn" data-role="reset" disabled>Reset</button>
  </section>
  <p class="notice" data-role="wake" hidden>Screen may turn off. Keep the screen on in system settings.</p>
  <footer class="footer">On iOS Safari, GPS stops when the screen is locked or the app is in the background.</footer>
  <div class="sr-only" aria-live="polite" data-role="live"></div>
</main>
<div class="fatal" data-role="fatal" role="alert" hidden>
  <p class="fatal-title" data-role="fatal-title"></p>
  <p class="fatal-detail" data-role="fatal-detail"></p>
  <button type="button" class="btn primary" data-role="retry">Retry</button>
</div>
`;

const pad = (n: number) => String(n).padStart(2, '0');

export function formatTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

export function createUi(root: HTMLElement, h: UiHandlers) {
  root.innerHTML = TEMPLATE;
  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const role = <T extends HTMLElement>(name: string) => q<T>(`[data-role="${name}"]`);

  const unitButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-unit]')];
  const gear = q<HTMLButtonElement>('.gear');
  const panel = q<HTMLElement>('#limit-panel');
  const input = q<HTMLInputElement>('#limit-input');
  const banner = q<HTMLElement>('.banner');
  const speedEl = role('speed');
  const runBtn = role<HTMLButtonElement>('run');
  const resetBtn = role<HTMLButtonElement>('reset');
  const fatal = role('fatal');
  const retryBtn = role<HTMLButtonElement>('retry');

  let lastLiveAt = -Infinity;
  let lastLiveText = '';
  let shownUnit: Unit | null = null;
  let shownLimit: number | null | undefined;

  unitButtons.forEach((b) => b.addEventListener('click', () => h.onUnit(b.dataset.unit as Unit)));
  gear.addEventListener('click', () => {
    const open = panel.hidden;
    panel.hidden = !open;
    gear.setAttribute('aria-expanded', String(open));
    if (open) input.focus();
  });
  runBtn.addEventListener('click', () => h.onToggleRun());
  resetBtn.addEventListener('click', () => h.onReset());
  retryBtn.addEventListener('click', () => h.onRetry());

  let unit: Unit = 'kmh';
  input.addEventListener('input', () => {
    const v = input.valueAsNumber;
    h.onLimit(Number.isFinite(v) && v > 0 ? unitToKmh(v, unit) : null);
  });

  function render(v: UiView) {
    unit = v.unit;
    const { snapshot: s } = v;
    document.body.dataset.alert = String(v.alert);

    unitButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unit === v.unit)));
    role('speed-unit').textContent =
      v.state === 'paused' ? `${UNIT_LABEL[v.unit]} · PAUSED` : UNIT_LABEL[v.unit];
    role('limit-label').textContent = `Speed limit (${UNIT_LABEL[v.unit]})`;

    // Do not rewrite the field while the user is typing in it.
    if (v.unit !== shownUnit || (v.limitKmh !== shownLimit && document.activeElement !== input)) {
      input.value = v.limitKmh === null ? '' : String(Math.round(kmhToUnit(v.limitKmh, v.unit)));
      shownUnit = v.unit;
      shownLimit = v.limitKmh;
    }

    const speed = v.state === 'idle' ? '--' : String(Math.round(kmhToUnit(s.currentKmh, v.unit)));
    speedEl.textContent = speed;
    speedEl.classList.toggle('dim', v.state === 'paused' || v.searching);
    speedEl.classList.toggle('placeholder', v.state === 'idle');
    banner.hidden = !(v.searching && v.state === 'running');

    role('max').textContent = String(Math.round(kmhToUnit(s.maxKmh, v.unit)));
    role('avg').textContent = String(Math.round(kmhToUnit(s.avgKmh, v.unit)));
    role('dist').textContent =
      `${kmToUnitDistance(s.distanceM / 1000, v.unit).toFixed(1)} ${v.unit === 'kmh' ? 'km' : 'mi'}`;
    role('time').textContent = formatTime(s.elapsedMs);

    runBtn.textContent = RUN_LABEL[v.state];
    resetBtn.disabled = v.state === 'idle';

    // The visible numeral is not live; this mirror is written at most every 5 s.
    if (v.state !== 'idle') {
      const text = `${speed} ${UNIT_LABEL[v.unit]}`;
      const now = Date.now();
      if (text !== lastLiveText && now - lastLiveAt >= LIVE_INTERVAL_MS) {
        role('live').textContent = text;
        lastLiveText = text;
        lastLiveAt = now;
      }
    }
  }

  function showError(e: UiError | null) {
    fatal.hidden = e === null;
    if (e === null) return;
    role('fatal-title').textContent =
      e === 'denied'
        ? 'Location access is required.'
        : e === 'unsupported'
          ? 'This device does not support GPS'
          : 'This app needs HTTPS';
    role('fatal-detail').textContent =
      e === 'denied' ? 'Allow location for this site in your browser settings, then tap Retry.' : '';
    role('fatal-detail').hidden = e !== 'denied';
    retryBtn.hidden = e !== 'denied';
    if (e === 'denied') retryBtn.focus();
  }

  function setWakeNotice(show: boolean) {
    role('wake').hidden = !show;
  }

  return { render, showError, setWakeNotice };
}
