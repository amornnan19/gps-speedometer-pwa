export const VIBRATE_INTERVAL_MS = 3000;

export class SpeedAlert {
  private lastVibrateAt: number | null = null;

  check(
    filteredKmh: number,
    thresholdKmh: number | null,
    now: number,
  ): { active: boolean; vibrate: boolean } {
    const active = thresholdKmh !== null && filteredKmh > thresholdKmh;
    const vibrate =
      active && (this.lastVibrateAt === null || now - this.lastVibrateAt >= VIBRATE_INTERVAL_MS);
    if (vibrate) this.lastVibrateAt = now;
    return { active, vibrate };
  }

  reset(): void {
    this.lastVibrateAt = null;
  }
}
