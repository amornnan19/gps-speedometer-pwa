export function createWakeLock(): {
  supported: boolean;
  acquire(): Promise<void>;
  release(): Promise<void>;
} {
  const supported = 'wakeLock' in navigator;
  let wanted = false;
  let sentinel: WakeLockSentinel | null = null;

  async function request() {
    if (!supported) return;
    let s: WakeLockSentinel;
    try {
      s = await navigator.wakeLock.request('screen');
    } catch {
      // Denied or unavailable (low battery, hidden tab): the notice in the UI covers it.
      return;
    }
    // release() ran while this request was in flight: drop the lock we just got.
    if (!wanted) {
      try {
        await s.release();
      } catch {
        // Already released by the browser.
      }
      return;
    }
    try {
      await sentinel?.release();
    } catch {
      // Already released by the browser.
    }
    sentinel = s;
  }

  document.addEventListener('visibilitychange', () => {
    if (wanted && !document.hidden) void request();
  });

  return {
    supported,
    async acquire() {
      wanted = true;
      await request();
    },
    async release() {
      wanted = false;
      const s = sentinel;
      sentinel = null;
      try {
        await s?.release();
      } catch {
        // Already released by the browser.
      }
    },
  };
}
