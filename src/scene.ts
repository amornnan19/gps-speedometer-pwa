/**
 * ASCII roadside scene on one <canvas>, behind the UI. The rendering technique is
 * ported from ascii-flight/AsciiVoyage.tsx: the sky, two tree lines and the ground
 * are rendered once into periodic canvases and scrolled each frame with drawImage.
 * The scroll offset follows the speed through `advance`.
 */

export const KMH_PER_UNIT = 20;
export const MAX_MULTIPLIER = 6;
export const MAX_DT = 0.05;

// Canvas CSS opacity. Lower while the alert is on so white numerals keep >= 7:1 over red.
export const SCENE_OPACITY = 0.3;
export const SCENE_OPACITY_ALERT = 0.2;

const CHAR_SIZE = 5;
const MAX_DPR = 2;
const GROUND_TOP = 0.735;

// ---------- noise ----------
const fract = (v: number) => v - Math.floor(v);
const h1 = (i: number) => fract(Math.sin(i * 127.1 + 311.7) * 43758.5453);
const h2 = (x: number, y: number) => fract(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453);
const sm = (x: number) => x * x * (3 - 2 * x);
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mod = (a: number, n: number) => ((a % n) + n) % n;
const noise2 = (x: number, y: number) => {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    fx = sm(x - xi),
    fy = sm(y - yi);
  const a = h2(xi, yi),
    b = h2(xi + 1, yi),
    c = h2(xi, yi + 1),
    d = h2(xi + 1, yi + 1);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
};
// value noise that repeats every K lattice cells, so a layer can scroll forever
const pn = (x: number, K: number, seed: number) => {
  const i = Math.floor(x),
    f = sm(x - i);
  return h1(mod(i, K) + seed) * (1 - f) + h1(mod(i + 1, K) + seed) * f;
};

/** Pure scroll clock: speed in, dt in, new offset time out. */
export function advance(t: number, speedKmh: number, dtSeconds: number): number {
  const multiplier = clamp(speedKmh / KMH_PER_UNIT, 0, MAX_MULTIPLIER);
  return t + Math.min(dtSeconds, MAX_DT) * multiplier;
}

interface TreeLayer {
  base: number;
  maxH: number;
  slot: number;
  seed: number;
  speed: number;
  a: number;
  dens: number;
  band: number;
}

// Tree lines, far to near. speed = columns per second. Each is a periodic canvas.
const TREES: TreeLayer[] = [
  { base: 0.62, maxH: 0.4, slot: 22, seed: 7, speed: 1.2, a: 0.6, dens: 0.55, band: 12 },
  { base: 0.72, maxH: 0.26, slot: 15, seed: 61, speed: 3.0, a: 0.95, dens: 0.65, band: 9 },
];

export interface Scene {
  setSpeed(kmh: number): void;
  setRunning(on: boolean): void;
  setBackground(color: string): void;
  setOpacity(o: number): void;
  dispose(): void;
}

export interface SceneOptions {
  background: string;
  ink: string;
  fontFamily: string;
}

export function createScene(canvas: HTMLCanvasElement, opts: SceneOptions): Scene {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { setSpeed() {}, setRunning() {}, setBackground() {}, setOpacity() {}, dispose() {} };
  const { ink: INK, fontFamily: FONT } = opts;
  let bg = opts.background;

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;

  let t = 0,
    last = performance.now(),
    raf = 0,
    disposed = false,
    animating = false,
    wantRunning = false,
    speedKmh = 0;
  let W = 0,
    H = 0,
    dpr = 1,
    fs = 8,
    cw = 5,
    ch = 9,
    cwD = 5,
    chD = 9,
    cols = 0,
    rows = 0,
    fontD = '',
    Pg = 0;
  let sky: HTMLCanvasElement | null = null,
    groundC: HTMLCanvasElement | null = null;
  let treeLayers: { c: HTMLCanvasElement; P: number }[] = [];

  function mkCanvas(wDev: number, hDev: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = Math.max(1, wDev);
    c.height = Math.max(1, hDev);
    const g = c.getContext('2d')!;
    g.font = fontD;
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    return [c, g];
  }
  const put = (g: CanvasRenderingContext2D, chr: string, x: number, y: number, a: number) => {
    g.globalAlpha = a;
    g.fillText(chr, (x + 0.5) * cwD, (y + 0.5) * chD);
  };
  const dotChar = (h: number) => (h < 0.6 ? '.' : h < 0.85 ? ':' : '·');

  // Sky: horizontal strokes outside a big arch, mist stipple everywhere above the trees.
  function buildSky() {
    const [c, g] = mkCanvas(cols * cwD, rows * chD);
    const cx = 0.5,
      cy = 0.46,
      rx = 0.4,
      ry = 0.52;
    const bright = (u: number, v: number) => {
      const e = ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2;
      return clamp((e - 1) / 0.12) * (1 - sm(clamp((v - 0.02) / 0.7)));
    };
    const lp = Math.max(2, Math.round(chD * 0.72)),
      th = Math.max(1, Math.round(lp * 0.52));
    g.fillStyle = INK;
    for (let k = 0; k * lp < c.height * 0.6; k++) {
      const y = k * lp,
        v = y / c.height;
      let pos = 0;
      while (pos < cols) {
        const len = 4 + Math.floor(h2(k * 1.7, pos) * 30),
          gap = Math.floor(h2(pos * 0.9, k) * 2.5);
        const b = bright((pos + len / 2) / cols, v) * (0.7 + 0.45 * h2(pos, k + 3));
        if (b > 0.1) {
          g.globalAlpha = clamp(b * 0.95, 0, 0.9);
          g.fillRect(pos * cwD, y, len * cwD, th);
        }
        pos += len + gap;
      }
    }
    for (let y = 0; y < rows * 0.72; y++)
      for (let x = 0; x < cols; x++) {
        const v = y / rows,
          u = x / cols;
        const mist = Math.exp(-(((v - 0.42) / 0.3) ** 2)) * 0.95 * (0.4 + 0.6 * noise2(x * 0.06, y * 0.16 + 3));
        if (h2(x * 1.9, y * 2.3) < mist)
          put(g, dotChar(h2(x, y * 5)), x, y, 0.4 + 0.35 * bright(u, v) + 0.2 * h2(y, x));
      }
    return c;
  }

  // One periodic tree line: silhouettes erase what is behind them (so the background
  // colour is baked in here) with a stipple of mist above.
  function buildTrees(L: TreeLayer) {
    const N = Math.ceil(cols / L.slot),
      P = N * L.slot;
    const [c, g] = mkCanvas(P * cwD, rows * chD);
    const baseRow = L.base * rows,
      maxH = L.maxH * rows;
    g.fillStyle = INK;
    for (let x = 0; x < P; x++) {
      let top = baseRow;
      const i0 = Math.floor(x / L.slot);
      for (let di = -2; di <= 2; di++) {
        const i = i0 + di,
          idx = mod(i, N),
          cxT = (i + 0.5) * L.slot;
        const hh = maxH * (0.3 + 0.7 * h1(idx * 3.7 + L.seed)),
          hw = L.slot * (0.55 + 0.5 * h1(idx * 5.1 + L.seed));
        const d = Math.abs(x + 0.5 - cxT);
        if (d < hw) top = Math.min(top, baseRow - hh * Math.pow(1 - d / hw, 0.9) * (1 + 0.1 * Math.sin(d * 1.9)));
      }
      const r0 = Math.floor(top);
      g.globalAlpha = 1;
      g.fillStyle = bg;
      g.fillRect(x * cwD, r0 * chD, cwD, c.height);
      g.fillStyle = INK;
      put(g, ':', x, r0, L.a);
      for (let d = 1; d <= L.band; d++) {
        const y = r0 - d;
        if (y < 0) break;
        const p = L.dens * Math.exp(-d / (L.band * 0.4)),
          h = h2(x * 1.3 + L.seed, y * 1.7);
        if (h < p) put(g, dotChar(h2(x, y * 3)), x, y, L.a * (0.35 + 0.65 * (1 - d / L.band)));
      }
    }
    return { c, P };
  }

  // Ground: periodic dotted strokes, one canvas row per screen row so each can scroll on its own.
  function buildGround() {
    Pg = Math.ceil(cols / 20) * 20;
    const gr = Math.ceil((1 - GROUND_TOP) * rows) + 1;
    const [c, g] = mkCanvas(Pg * cwD, gr * chD);
    g.fillStyle = INK;
    for (let r = 0; r < gr; r++) {
      const near = r / gr;
      for (let x = 0; x < Pg; x++) {
        const n =
          pn(x / 5, Pg / 5, r * 13) * 0.5 + pn(x / 10, Pg / 10, r * 7 + 3) * 0.3 + pn(x / 20, Pg / 20, r * 3 + 9) * 0.2;
        const cl = clamp((n - 0.42) * 3.2);
        if (cl <= 0) continue;
        const h = h2(x * 1.1, r * 2.7),
          dens = 0.25 + 0.6 * cl;
        if (h > dens) continue;
        const chr = cl > 0.8 && h < 0.25 ? '-' : cl > 0.55 ? ':' : h < 0.6 ? '.' : '·';
        put(g, chr, x, r, (0.3 + 0.55 * cl) * (0.75 + 0.25 * near));
      }
    }
    return c;
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    W = r.width;
    H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    fs = CHAR_SIZE * Math.max(0.62, Math.min(1.6, W / 1000));
    fontD = '500 ' + fs * dpr + 'px ' + FONT;
    ctx!.font = fontD;
    cwD = Math.max(2, Math.round(ctx!.measureText('M').width));
    chD = Math.max(3, Math.round(fs * dpr * 1.12));
    cw = cwD / dpr;
    ch = chD / dpr;
    cols = Math.ceil(W / cw) + 1;
    rows = Math.ceil(H / ch);
    sky = buildSky();
    treeLayers = TREES.map(buildTrees);
    groundC = buildGround();
    draw();
  }

  // draw a periodic canvas of css width Pcss scrolled left by `off` css px, tiled to cover the stage
  function drawLoop(c: HTMLCanvasElement, Pcss: number, off: number, y: number, h: number, sy = 0, sh = c.height) {
    for (let x = -mod(off, Pcss); x < W; x += Pcss) ctx!.drawImage(c, 0, sy, c.width, sh, x, y, Pcss, h);
  }

  function draw() {
    if (!W || !sky || !groundC) return;
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx!.globalAlpha = 1;
    ctx!.fillStyle = bg;
    ctx!.fillRect(0, 0, W, H);
    ctx!.drawImage(sky, 0, 0, cols * cw, rows * ch);

    treeLayers.forEach((tl, i) => drawLoop(tl.c, tl.P * cw, t * TREES[i].speed * cw, 0, rows * ch));

    // ground rows: nearer rows scroll faster and shimmer out of phase
    const gr = Math.ceil((1 - GROUND_TOP) * rows) + 1,
      y0 = Math.floor(GROUND_TOP * rows) * ch;
    for (let r = 0; r < gr; r++) {
      const sp = 1.6 + r * 0.22 + h1(r) * 0.6;
      ctx!.globalAlpha = 0.8 + 0.2 * Math.sin(t * 1.3 + r * 1.7);
      drawLoop(groundC, Pg * cw, t * sp * cw, y0 + r * ch, ch + 0.5, r * chD, chD);
    }
    ctx!.globalAlpha = 1;
  }

  function frame(now: number) {
    if (disposed || !animating) return;
    const dt = (now - last) / 1000;
    last = now;
    t = advance(t, speedKmh, dt);
    draw();
    raf = requestAnimationFrame(frame);
  }

  // The loop runs only while a trip is running, the tab is visible, the canvas has
  // size and the user has not asked for reduced motion. Otherwise: one still frame.
  function sync() {
    if (disposed) return;
    const next = wantRunning && !document.hidden && W > 0 && !reducedMotion?.matches;
    if (next === animating) return;
    animating = next;
    if (animating) {
      last = performance.now(); // no time jump after a pause
      raf = requestAnimationFrame(frame);
    } else {
      cancelAnimationFrame(raf);
      draw();
    }
  }

  const ro = new ResizeObserver(() => {
    resize();
    sync();
  });
  ro.observe(canvas);
  document.addEventListener('visibilitychange', sync);
  reducedMotion?.addEventListener('change', sync);
  resize();

  return {
    setSpeed(kmh) {
      speedKmh = kmh;
    },
    setRunning(on) {
      wantRunning = on;
      sync();
    },
    setBackground(color) {
      if (color === bg) return;
      bg = color;
      if (!W) return;
      treeLayers = TREES.map(buildTrees);
      if (!animating) draw();
    },
    setOpacity(o) {
      canvas.style.opacity = String(o);
    },
    dispose() {
      disposed = true;
      animating = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener('visibilitychange', sync);
      reducedMotion?.removeEventListener('change', sync);
    },
  };
}
