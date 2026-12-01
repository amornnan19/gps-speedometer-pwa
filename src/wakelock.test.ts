import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWakeLock } from './wakelock.ts';

// Lets queued promise callbacks run before the test asserts.
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function sentinel() {
  return { release: vi.fn(async () => {}) };
}

function stubBrowser() {
  const listeners: Array<() => void> = [];
  const doc = {
    hidden: false,
    addEventListener(_type: string, fn: () => void) {
      listeners.push(fn);
    },
  };
  const request = vi.fn();
  vi.stubGlobal('navigator', { wakeLock: { request } });
  vi.stubGlobal('document', doc);
  return {
    request,
    doc,
    fireVisibilityChange: () => listeners.forEach((fn) => fn()),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createWakeLock', () => {
  it('is unsupported without navigator.wakeLock and acquire resolves quietly', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('document', { hidden: false, addEventListener: vi.fn() });
    const wake = createWakeLock();
    expect(wake.supported).toBe(false);
    await expect(wake.acquire()).resolves.toBeUndefined();
  });

  it('requests a screen lock on acquire and releases the sentinel on release', async () => {
    const { request } = stubBrowser();
    const s = sentinel();
    request.mockResolvedValue(s);
    const wake = createWakeLock();
    await wake.acquire();
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith('screen');
    await wake.release();
    expect(s.release).toHaveBeenCalledOnce();
  });

  it('releases a sentinel that arrives after release() was called', async () => {
    const { request } = stubBrowser();
    let resolveRequest!: (s: ReturnType<typeof sentinel>) => void;
    request.mockReturnValue(new Promise((resolve) => (resolveRequest = resolve)));
    const wake = createWakeLock();
    const pending = wake.acquire();
    await wake.release();
    const late = sentinel();
    resolveRequest(late);
    await pending;
    expect(late.release).toHaveBeenCalledOnce();
    await expect(wake.release()).resolves.toBeUndefined();
  });

  it('re-requests on visibilitychange only while wanted and visible', async () => {
    const { request, doc, fireVisibilityChange } = stubBrowser();
    request.mockImplementation(async () => sentinel());
    const wake = createWakeLock();

    await wake.acquire();
    expect(request).toHaveBeenCalledTimes(1);

    fireVisibilityChange();
    await flush();
    expect(request).toHaveBeenCalledTimes(2);

    doc.hidden = true;
    fireVisibilityChange();
    await flush();
    expect(request).toHaveBeenCalledTimes(2);

    doc.hidden = false;
    await wake.release();
    fireVisibilityChange();
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('releases the old sentinel when a re-request keeps the new one', async () => {
    const { request, fireVisibilityChange } = stubBrowser();
    const first = sentinel();
    const second = sentinel();
    request.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const wake = createWakeLock();
    await wake.acquire();
    fireVisibilityChange();
    await flush();
    expect(first.release).toHaveBeenCalledOnce();
    expect(second.release).not.toHaveBeenCalled();
    await wake.release();
    expect(second.release).toHaveBeenCalledOnce();
    expect(first.release).toHaveBeenCalledOnce();
  });

  it('does not throw out of acquire when the request is rejected', async () => {
    const { request } = stubBrowser();
    request.mockRejectedValue(new Error('NotAllowedError'));
    const wake = createWakeLock();
    await expect(wake.acquire()).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledOnce();
  });
});
