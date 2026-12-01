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
- Alert state: full background red, numerals white.
- Tabular-nums font feature so digits do not jitter in width.

## 7. Tech stack

- Vite + TypeScript, no UI framework (single screen; vanilla DOM is enough).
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

Manual (real device, outdoors):

- Walk, then drive; compare against the car speedometer or another GPS app (±3 km/h expected).
- Deny permission, then retry.
- Install to the home screen; enable airplane mode with GPS on; the app still loads and measures.

## 11. Done criteria

- `npm run build` and `npm test` pass.
- Lighthouse PWA audit: installable, offline-capable.
- Manual device checks in section 10 completed on one Android and one iOS device, with notes on the iOS background limitation.

## 12. Decisions taken

| Decision                                 | Rejected alternative | Reason                                                    |
| ---------------------------------------- | -------------------- | --------------------------------------------------------- |
| Vanilla TS, no framework                 | React                | One screen, ~300 lines; framework adds weight for nothing |
| `coords.speed` first, Haversine fallback | Haversine only       | Device-reported speed uses Doppler and is smoother        |
| EMA smoothing                            | Kalman filter        | Good enough for display; far simpler                      |
| No backend, no history in v1             | IndexedDB trips      | Keeps v1 small; history is the first v2 item              |
