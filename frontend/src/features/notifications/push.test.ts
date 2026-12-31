import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  pushKey: vi.fn(),
  savePushSubscription: vi.fn(),
  removePushSubscription: vi.fn(),
}));
vi.mock('./api', () => ({ notificationsApi: api }));

import { disablePush, enablePush, forgetPushDevice, keyBytes, readPushState } from './push';

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/one';
const DEVICE = { endpoint: ENDPOINT, p256dh: 'k', auth: 'a' };

/** A browser with (or without) a service worker, in the given permission state. */
function browser(o: { permission?: string; device?: boolean; userAgent?: string; push?: boolean }) {
  const device = {
    endpoint: ENDPOINT,
    toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'k', auth: 'a' } }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
  const pushManager = {
    getSubscription: vi.fn().mockResolvedValue(o.device ? device : null),
    subscribe: vi.fn().mockResolvedValue(device),
  };
  const store = new Map<string, string>();
  const Notification = {
    permission: o.permission ?? 'default',
    requestPermission: vi.fn().mockResolvedValue(o.permission ?? 'granted'),
  };
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false }),
    ...(o.push === false ? {} : { PushManager: {}, Notification }),
  });
  vi.stubGlobal('Notification', Notification);
  vi.stubGlobal('navigator', {
    userAgent: o.userAgent ?? 'Android',
    maxTouchPoints: 5,
    serviceWorker: { getRegistration: () => Promise.resolve({ pushManager }) },
  });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  return { device, pushManager };
}

describe('phone notifications of this device', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.pushKey.mockResolvedValue({ publicKey: 'AQID' });
    api.savePushSubscription.mockResolvedValue(undefined);
    api.removePushSubscription.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads a key without padding', () => {
    expect([...keyBytes('-_8')]).toEqual([251, 255]);
  });

  it('is not offered when the server has no key', async () => {
    browser({});
    api.pushKey.mockResolvedValue({ publicKey: null });
    expect(await readPushState('ar')).toBe('unavailable');
  });

  it('asks an iPhone to install the app first, and hides on other browsers without push', async () => {
    browser({ push: false, userAgent: 'iPhone' });
    expect(await readPushState('ar')).toBe('needs-install');
    browser({ push: false });
    expect(await readPushState('ar')).toBe('unavailable');
  });

  it('knows blocked, off and on, and saves a device that is on for the present account', async () => {
    browser({ permission: 'denied' });
    expect(await readPushState('ar')).toBe('blocked');
    browser({ permission: 'granted' });
    expect(await readPushState('ar')).toBe('off');
    expect(api.savePushSubscription).not.toHaveBeenCalled();
    browser({ permission: 'granted', device: true });
    expect(await readPushState('en')).toBe('on');
    expect(api.savePushSubscription).toHaveBeenCalledWith({ ...DEVICE, locale: 'en' });
  });

  it('turns on, and signing out removes the device once', async () => {
    const { pushManager } = browser({ permission: 'granted' });
    expect(await enablePush('ar')).toBe('on');
    expect([...pushManager.subscribe.mock.calls[0]![0].applicationServerKey]).toEqual([1, 2, 3]);
    forgetPushDevice();
    forgetPushDevice();
    expect(api.removePushSubscription).toHaveBeenCalledTimes(1);
    expect(api.removePushSubscription).toHaveBeenCalledWith(ENDPOINT);
  });

  it('saves nothing when permission is refused', async () => {
    browser({ permission: 'denied' });
    expect(await enablePush('ar')).toBe('blocked');
    expect(api.savePushSubscription).not.toHaveBeenCalled();
  });

  it('turns off on the server and in the browser', async () => {
    const { device } = browser({ permission: 'granted', device: true });
    expect(await disablePush()).toBe('off');
    expect(api.removePushSubscription).toHaveBeenCalledWith(ENDPOINT);
    expect(device.unsubscribe).toHaveBeenCalled();
  });
});
