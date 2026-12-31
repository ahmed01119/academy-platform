import { notificationsApi } from './api';

/*
 * Phone notifications of this browser (owner decision 2026-12-31). The service worker (public/sw.js) shows them; it is
 * registered by ServiceWorkerRegistrar, and never on localhost.
 */

export type PushState =
  /** This server or browser has no phone notifications. */
  | 'unavailable'
  /** iPhone and iPad: only from the app on the Home Screen. */
  | 'needs-install'
  /** Refused in the browser's settings; only the user can change it there. */
  | 'blocked'
  | 'off'
  | 'on';

/** The device saved for the signed-in account, so signing out can remove it without waiting for anything. */
const DEVICE_KEY = 'sportexus_push_endpoint';

function storeDevice(endpoint: string | null): void {
  try {
    if (endpoint) localStorage.setItem(DEVICE_KEY, endpoint);
    else localStorage.removeItem(DEVICE_KEY);
  } catch {
    // Without storage, signing out leaves the device to whoever allows notifications on it next.
  }
}

function isAppleMobile(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    // iPadOS calls itself a Mac, with a touch screen.
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

function isInstalled(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

const hasPush = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** The browser wants the key as bytes. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const text = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

async function save(subscription: PushSubscription, locale: 'ar' | 'en'): Promise<void> {
  const { endpoint, keys } = subscription.toJSON();
  await notificationsApi.savePushSubscription({
    endpoint: endpoint!,
    p256dh: keys!.p256dh!,
    auth: keys!.auth!,
    locale,
  });
  storeDevice(endpoint!);
}

/**
 * What this device can do now. A device that is already on is saved again, so it belongs to the account that is
 * signed in and speaks its language.
 */
export async function readPushState(locale: 'ar' | 'en'): Promise<PushState> {
  if (typeof window === 'undefined') return 'unavailable';
  const { publicKey } = await notificationsApi.pushKey();
  if (!publicKey) return 'unavailable';
  if (!hasPush()) return isAppleMobile() && !isInstalled() ? 'needs-install' : 'unavailable';
  if (Notification.permission === 'denied') return 'blocked';
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription || Notification.permission !== 'granted') return 'off';
  await save(subscription, locale);
  return 'on';
}

/** Asks for permission (call it from a tap) and turns this device on. */
export async function enablePush(locale: 'ar' | 'en'): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const { publicKey } = await notificationsApi.pushKey();
  const registration = await navigator.serviceWorker.getRegistration();
  if (!publicKey || !registration) throw new Error('Phone notifications are not ready');
  const options = { userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) };
  let subscription: PushSubscription;
  try {
    subscription = await registration.pushManager.subscribe(options);
  } catch (err) {
    // The device was turned on with an earlier key of the server: start again with the present one.
    const old = await registration.pushManager.getSubscription();
    if (!old) throw err;
    await old.unsubscribe();
    subscription = await registration.pushManager.subscribe(options);
  }
  await save(subscription, locale);
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) {
    await notificationsApi.removePushSubscription(subscription.endpoint);
    await subscription.unsubscribe();
  }
  storeDevice(null);
  return 'off';
}

/** Signing out: this device stops getting the account's notifications. Does not wait and never throws. */
export function forgetPushDevice(): void {
  if (typeof window === 'undefined') return;
  let endpoint: string | null = null;
  try {
    endpoint = localStorage.getItem(DEVICE_KEY);
  } catch {
    return;
  }
  if (!endpoint) return;
  storeDevice(null);
  notificationsApi.removePushSubscription(endpoint).catch(() => undefined);
}
