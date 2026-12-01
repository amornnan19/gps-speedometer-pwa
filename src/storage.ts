import type { Unit } from './speed.ts';

const UNIT_KEY = 'speedo.unit';
const LIMIT_KEY = 'speedo.limitKmh';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Private mode or storage disabled: the setting just does not persist.
  }
}

export function getUnit(): Unit {
  return read(UNIT_KEY) === 'mph' ? 'mph' : 'kmh';
}

export function setUnit(u: Unit): void {
  write(UNIT_KEY, u);
}

export function getLimitKmh(): number | null {
  const raw = read(LIMIT_KEY);
  if (raw === null) return null;
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function setLimitKmh(v: number | null): void {
  write(LIMIT_KEY, v === null ? null : String(v));
}
