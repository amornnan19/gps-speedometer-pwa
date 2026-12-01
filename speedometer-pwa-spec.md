# GPS Speedometer PWA — Spec

## 1. Goal

A small installable PWA that shows the user's current speed from GPS, plus trip stats (max, average, distance, time). Runs fully client-side: no backend, no account, no data leaves the device.

## 2. Scope

### v1 (in scope)

- Live speed display, large and readable at a glance
- Unit toggle: km/h and mph (persisted)
- Trip stats: max speed, average speed, distance, elapsed time
- Start / Pause / Reset controls
- Speed limit alert (user-set threshold; vibration + screen color change)
- Keep screen awake while a trip is running
- Installable (manifest + service worker), works offline after first load
- Full-screen animated ASCII background scene (roadside scenery) whose scroll speed follows the filtered speed (section 6.1)

### v2 (out of scope for now)

- HUD mode (mirrored display for windshield reflection)
- Trip history in IndexedDB, with a speed-over-time chart
- Export trip as GPX

## 3. Users and use cases

- A driver or cyclist wants a phone speedometer without installing a native app.
- Phone is mounted on a dash or handlebar; the screen stays on, one-glance readability.

## 4. Functional requirements

### 4.1 Speed source

- Use `navigator.geolocation.watchPosition` with `{ enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }`.
- Primary: `coords.speed` (m/s). Convert: km/h = m/s × 3.6; mph = m/s × 2.23694.
- Fallback when `coords.speed` is `null`: compute from the previous accepted fix using the Haversine distance divided by the timestamp delta.
- Discard a fix when `coords.accuracy` > 50 m, or when the timestamp delta is <= 0.

### 4.2 Noise filtering

- Treat speed below 1.5 km/h as 0 (stationary GPS jitter).
- Smooth the displayed value with an exponential moving average, alpha = 0.4. Max, average and distance use the filtered value, not the raw one.
- Distance is accumulated only while filtered speed > 0.

### 4.3 Trip state machine

States: `idle` → `running` ⇄ `paused` → (Reset) → `idle`.

- `idle`: GPS watch not started; display shows `--`.
- `running`: watch active, stats update, wake lock held.
- `paused`: watch stopped, stats frozen, wake lock released.
- Reset clears all stats and returns to `idle`.
- Average speed = total distance / elapsed moving-or-paused-excluded time (time spent in `running` only).

### 4.4 Speed limit alert

- Optional threshold input (in the current unit). Empty = alert disabled.
- When filtered speed > threshold: background turns red and `navigator.vibrate(200)` fires, at most once every 3 s.
- Clears automatically when speed drops to threshold or below.
- Vibration is skipped silently where unsupported (iOS).

### 4.5 Wake lock

- Request `navigator.wakeLock.request('screen')` on entering `running`.
- Re-acquire on `visibilitychange` when the page becomes visible again while `running`.
- If unsupported, show a one-line notice: "Screen may turn off. Keep the screen on in system settings."

### 4.6 Permissions and errors

| Case                           | Behavior                                                                 |
| ------------------------------ | ------------------------------------------------------------------------ |
| Permission denied              | Full-screen message explaining location is required, with a Retry button |
| Position unavailable / timeout | Non-blocking banner "Searching for GPS…"; keep the last value dimmed     |
| Insecure context (non-HTTPS)   | Message: "This app needs HTTPS"; GPS is not requested                    |
| Geolocation unsupported        | Message: "This device does not support GPS"                              |

## 5. Non-functional requirements

- **Privacy:** no network requests after the app shell loads; no analytics. Location data stays in memory (v1).
- **Performance:** UI update on every GPS fix; no layout thrash; first load < 100 KB transferred (gzip).
- **Offline:** the app shell is precached; the app works with no network (GPS needs no network).
- **Accessibility:** speed readout has `aria-live="polite"` throttled to once per 5 s; buttons are >= 48 px; contrast ratio >= 7:1 (outdoor sunlight).
- **Browsers:** current Chrome/Android, Safari/iOS 16.4+. Safari limitation: GPS stops when the screen is locked or the app is backgrounded; document this in the UI footer.

## 6. UI

Single screen, portrait first, landscape supported.

```
┌────────────────────────┐
│  [km/h | mph]   ⚙ limit │
│                        │
│          87            │   ← speed, ~40vh font size
│         km/h           │
│                        │
│  MAX 112   AVG 74      │
│  DIST 18.4 km  00:14:52│
│                        │
│  [ Start ]  [ Reset ]  │
└────────────────────────┘
```

- Dark theme by default (reduces glare at night); high-contrast white-on-black numerals.
- Alert state: full background red, numerals white. The scene's background colour switches to red too (6.1).
- Tabular-nums font feature so digits do not jitter in width.
- The ASCII scene sits behind the whole UI (6.1). The speed numerals, stats and buttons are DOM elements layered on top, never drawn on the canvas.

### 6.1 ASCII background scene

Reference for the look and the rendering technique: `/Users/amornnan/Documents/project/amornnan/ascii-flight/AsciiVoyage.tsx` (a pirate ship on a lake). That file is a style example only. Do not copy its ship, hat or mascots.

- **Theme:** roadside scenery in the same visual language: a misty sky of horizontal strokes and stipple, two tree lines at different depths, and a ground/road band of dotted strokes in the lower part. No ship, no mascot, no characters.
- **Glyphs:** `.` `:` `·` `-` only, opacity set per glyph through `globalAlpha`, one ink colour on one background colour.
- **Rendering:** one `<canvas>`, `position: fixed; inset: 0` behind the UI, no dependencies. The sky, tree lines and ground are rendered once into periodic canvases and scrolled each frame with `drawImage`; the frame loop is a handful of draw calls.
- **Speed binding:** scroll offset advances by `dt × k × speedKmh` (clamped). At 0 km/h the scene stands still; in `idle` and `paused` it is frozen. Nearer layers scroll faster than far ones (parallax, ratio as in the reference).
- **Alert colour:** background colour is changeable at runtime (`setBackground(color)`); the caches are rebuilt, which is acceptable because it only happens when the alert toggles, and must cost < 50 ms at 1080x2400.
- **Legibility:** scene opacity is capped so the numerals keep contrast >= 7:1 against what is behind them. Verify this against the brightest area of the scene, not the average.
- **Power:** the loop stops completely (no requestAnimationFrame) when the tab is hidden, when the state is not `running`, and the scene starts frozen when `prefers-reduced-motion: reduce` is set.
- **Resize:** rebuild the caches on resize and orientation change (ResizeObserver), cap `devicePixelRatio` at 2.
- **Font:** use the system monospace stack. No web font, to stay inside the 100 KB budget and keep offline simple. Glyph metrics are measured at runtime.

## 7. Tech stack

- Vite + TypeScript, no UI framework (single screen; vanilla DOM is enough). The ASCII scene is plain Canvas 2D.
- Package manager and script runner: bun (`bun install`, `bun run <script>`). `bun run test` runs Vitest; do not use `bun test` (bun's own runner).
- `vite-plugin-pwa` (Workbox `generateSW`) for manifest + service worker.
- Vitest for unit tests.
- Deploy: any static host over HTTPS.

## 8. Project layout

```
src/
  main.ts            # bootstrap, wire modules
  gps.ts             # watchPosition wrapper, accuracy filter, emits Fix events
  speed.ts           # haversine(), toKmh(), toMph(), ema(), noise floor
  trip.ts            # state machine + stats accumulator (pure, no DOM)
  alert.ts           # threshold check + vibrate throttle
  wakelock.ts        # acquire / reacquire / release
  scene.ts           # ASCII canvas background: periodic layers, scroll by speed, setBackground
  ui.ts              # DOM rendering, unit toggle, controls
  storage.ts         # localStorage: unit, threshold
  style.css
public/
  icons/             # 192, 512, maskable-512 PNG
vite.config.ts       # PWA manifest + workbox config
```

`speed.ts` and `trip.ts` are pure functions/classes so they can be unit-tested without a browser.

## 9. PWA manifest

- `name`: "GPS Speedometer", `short_name`: "Speedo"
- `display`: `standalone`, `orientation`: `any`
- `theme_color` / `background_color`: `#000000`
- Icons: 192, 512, and a maskable 512.

## 10. Tests

Unit (Vitest):

- `haversine`: known pair of coordinates returns the expected distance within 1 %.
- `toKmh(10)` = 36; `toMph(10)` ≈ 22.37.
- Noise floor: raw 1.0 km/h → 0; raw 2.0 km/h → passes through.
- EMA: a step from 0 to 100 converges monotonically, never overshoots.
- Trip: `running` → `paused` freezes elapsed time; average uses running time only; Reset zeroes everything.
- Fix rejection: accuracy 80 m is discarded; timestamp delta 0 is discarded.
- Alert: vibration is throttled to once per 3 s.
- Scene: the scroll-offset function is pure (speed in, dt in, offset out) and tested: 0 km/h gives no movement; offset is monotonic in speed; a large dt is clamped.

Manual (real device, outdoors):

- Walk, then drive; compare against the car speedometer or another GPS app (±3 km/h expected).
- Deny permission, then retry.
- Install to the home screen; enable airplane mode with GPS on; the app still loads and measures.
- Read the speed numerals in direct sunlight with the scene running; confirm the scene does not hurt legibility and the red alert state is obvious.
- Run a 15 minute trip and check battery drain and device heat with the scene running.

## 11. Done criteria

- `bun run build` and `bun run test` pass.
- Chrome DevTools > Application: the manifest is valid, the app is installable, and the service worker serves the app offline after first load (Lighthouse 12+ no longer has a PWA category).
- Manual device checks in section 10 completed on one Android and one iOS device, with notes on the iOS background limitation.

## 12. Decisions taken

| Decision                                 | Rejected alternative | Reason                                                    |
| ---------------------------------------- | -------------------- | --------------------------------------------------------- |
| Vanilla TS, no framework                 | React                | One screen, ~300 lines; framework adds weight for nothing |
| `coords.speed` first, Haversine fallback | Haversine only       | Device-reported speed uses Doppler and is smoother        |
| EMA smoothing                            | Kalman filter        | Good enough for display; far simpler                      |
| No backend, no history in v1             | IndexedDB trips      | Keeps v1 small; history is the first v2 item              |
| ASCII scene on canvas, behind DOM UI     | Draw numerals in the canvas | Numerals stay real text: crisp, selectable, `aria-live`, contrast under our control |
| Roadside scenery scrolling with speed    | Lake/ship scene from the reference, mascots | The scene should say "moving", and the reference is only a style example |
| bun as package manager                   | npm                  | Repo already has `bun.lock`                               |
