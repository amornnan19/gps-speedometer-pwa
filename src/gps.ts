import { haversine } from './speed.ts';

export interface Fix {
  lat: number;
  lon: number;
  speed: number | null;
  accuracy: number;
  timestamp: number;
}

export interface Accepted {
  fix: Fix;
  speedMs: number;
  distanceM: number;
}

export const MAX_ACCURACY_M = 50;

/** Accepts or rejects raw fixes. Pure: does not touch `navigator`. */
export class FixGate {
  private prev: Fix | null = null;

  evaluate(raw: Fix): Accepted | null {
    if (raw.accuracy > MAX_ACCURACY_M) return null;
    const dtMs = this.prev ? raw.timestamp - this.prev.timestamp : 0;
    if (this.prev && dtMs <= 0) return null;

    const distanceM = this.prev ? haversine(this.prev.lat, this.prev.lon, raw.lat, raw.lon) : 0;
    const reported = raw.speed !== null && Number.isFinite(raw.speed) && raw.speed >= 0 ? raw.speed : null;
    const speedMs = reported ?? (this.prev ? distanceM / (dtMs / 1000) : 0);

    this.prev = raw;
    return { fix: raw, speedMs, distanceM };
  }

  reset(): void {
    this.prev = null;
  }
}

export type GpsError = 'denied' | 'unavailable' | 'timeout' | 'unsupported' | 'insecure';

export interface GpsHandlers {
  onFix(a: Accepted): void;
  onRejected(): void;
  onError(e: GpsError): void;
}

export function createGps(h: GpsHandlers): { start(): void; stop(): void } {
  const gate = new FixGate();
  let watchId: number | null = null;

  function stop() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  function start() {
    stop();
    if (!window.isSecureContext) return h.onError('insecure');
    if (!('geolocation' in navigator)) return h.onError('unsupported');
    gate.reset();
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const accepted = gate.evaluate({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          speed: pos.coords.speed,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp,
        });
        if (accepted) h.onFix(accepted);
        else h.onRejected();
      },
      (err) => h.onError(err.code === 1 ? 'denied' : err.code === 2 ? 'unavailable' : 'timeout'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
    );
  }

  return { start, stop };
}
