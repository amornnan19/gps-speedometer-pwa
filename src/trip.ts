export type TripState = 'idle' | 'running' | 'paused';

export interface TripSnapshot {
  state: TripState;
  currentKmh: number;
  maxKmh: number;
  avgKmh: number;
  distanceM: number;
  elapsedMs: number;
}

export class Trip {
  private state: TripState = 'idle';
  private currentKmh = 0;
  private maxKmh = 0;
  private distanceM = 0;
  private accumulatedMs = 0;
  private runStart = 0;

  start(now: number): void {
    if (this.state === 'running') return;
    this.state = 'running';
    this.runStart = now;
    // The speed from before a pause is stale: show 0 until the first new fix.
    this.currentKmh = 0;
  }

  pause(now: number): void {
    if (this.state !== 'running') return;
    this.accumulatedMs += now - this.runStart;
    this.state = 'paused';
  }

  reset(): void {
    this.state = 'idle';
    this.currentKmh = 0;
    this.maxKmh = 0;
    this.distanceM = 0;
    this.accumulatedMs = 0;
    this.runStart = 0;
  }

  update(filteredKmh: number, distanceM: number): void {
    if (this.state !== 'running') return;
    this.currentKmh = filteredKmh;
    this.maxKmh = Math.max(this.maxKmh, filteredKmh);
    if (filteredKmh > 0) this.distanceM += distanceM;
  }

  snapshot(now: number): TripSnapshot {
    const elapsedMs = this.accumulatedMs + (this.state === 'running' ? now - this.runStart : 0);
    const avgKmh = elapsedMs > 0 ? this.distanceM / 1000 / (elapsedMs / 3.6e6) : 0;
    return {
      state: this.state,
      currentKmh: this.currentKmh,
      maxKmh: this.maxKmh,
      avgKmh,
      distanceM: this.distanceM,
      elapsedMs,
    };
  }
}
