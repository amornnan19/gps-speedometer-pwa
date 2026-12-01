export type Unit = 'kmh' | 'mph';

export const NOISE_FLOOR_KMH = 1.5;
const MPH_PER_KMH = 0.621371;
const EARTH_RADIUS_M = 6371000;

export const toKmh = (ms: number) => ms * 3.6;
export const toMph = (ms: number) => ms * 2.23694;
export const kmhToUnit = (kmh: number, unit: Unit) => (unit === 'kmh' ? kmh : kmh * MPH_PER_KMH);
export const unitToKmh = (v: number, unit: Unit) => (unit === 'kmh' ? v : v / MPH_PER_KMH);
/** Kilometres to the distance unit shown for `unit`: km or miles. */
export const kmToUnitDistance = (km: number, unit: Unit) => (unit === 'kmh' ? km : km * MPH_PER_KMH);

/** Great-circle distance in metres. */
export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export const applyNoiseFloor = (kmh: number) => (kmh < NOISE_FLOOR_KMH ? 0 : kmh);

/** Exponential moving average. `prev === null` means no history: return `next`. */
export function ema(prev: number | null, next: number, alpha = 0.4): number {
  return prev === null ? next : prev + alpha * (next - prev);
}

/**
 * raw km/h -> noise floor -> EMA -> noise floor. The second floor is needed
 * because an EMA decays toward 0 but never reaches it. The EMA state keeps the
 * un-floored value.
 */
export class SpeedFilter {
  private state: number | null = null;

  push(rawKmh: number): number {
    this.state = ema(this.state, applyNoiseFloor(rawKmh));
    return applyNoiseFloor(this.state);
  }

  reset(): void {
    this.state = null;
  }
}
