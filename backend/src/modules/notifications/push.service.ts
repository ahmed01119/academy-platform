import { Inject, Injectable, Logger } from '@nestjs/common';
import { isPushEndpoint, localizeNotification, type SavePushSubscription } from '@academy/shared';
import { PrismaService } from '../database/prisma.service';
import { encryptPayload, readVapidKeys, vapidAuthorization, type VapidKeys } from './web-push';

export interface PushMessage {
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  title: string;
  body: string;
  href: string;
}

/** A notification with one device of its recipient, as the database returns it. No device: the last four are null. */
export interface DeviceRow {
  user_id: string;
  title: string;
  body: string;
  href: string | null;
  endpoint: string | null;
  p256dh: string | null;
  auth: string | null;
  locale: string | null;
}

/** The phone message of a notification, in the device's language. None without a device. */
export function toMessage(row: DeviceRow): PushMessage[] {
  if (!row.endpoint || !row.p256dh || !row.auth) return [];
  return [
    {
      userId: row.user_id,
      endpoint: row.endpoint,
      p256dh: row.p256dh,
      auth: row.auth,
      href: row.href ?? '/',
      ...localizeNotification(
        { title: row.title, body: row.body },
        row.locale === 'en' ? 'en' : 'ar',
      ),
    },
  ];
}

/** A phone that is off gets the message if it comes back within a day; later it is old news. */
const TTL_S = 24 * 60 * 60;
const TIMEOUT_MS = 10_000;
/** Messages sent at the same time: finishing a large academy's attendance must not open hundreds of connections. */
const PARALLEL = 20;

/**
 * Phone notifications (Web Push): free, through the browser's own push service. Off until VAPID_PUBLIC_KEY and
 * VAPID_PRIVATE_KEY are set (`node scripts/generate-vapid-keys.js`); notifications then stay inside the app.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly keys: VapidKeys | null;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {
    let keys: VapidKeys | null = null;
    try {
      keys = readVapidKeys(process.env);
    } catch (err) {
      this.logger.error(`Phone notifications are off: ${(err as Error).message}`);
    }
    this.keys = keys;
  }

  get publicKey(): string | null {
    return this.keys?.publicKey ?? null;
  }

  async saveSubscription(userId: string, dto: SavePushSubscription): Promise<void> {
    await this.prisma.withAuthLookupTransaction(
      { actorUserId: userId },
      (tx) =>
        tx.$executeRaw`SELECT public.save_push_subscription(${dto.endpoint}, ${dto.p256dh}, ${dto.auth}, ${dto.locale})`,
    );
  }

  /** Removes a device of this user (row security: nobody else's). */
  async removeSubscription(userId: string, endpoint: string): Promise<void> {
    await this.prisma.withAuthLookupTransaction({ actorUserId: userId }, (tx) =>
      tx.pushSubscription.deleteMany({ where: { userId, endpoint } }),
    );
  }

  /**
   * Sends notifications that were just created to the phones of the people they are for (owner request 2026-12-31).
   * Call it after the transaction that created them. Never throws; returns how many were accepted.
   */
  async deliver(actorUserId: string, notificationIds: string[]): Promise<number> {
    if (!this.keys || notificationIds.length === 0) return 0;
    try {
      const rows = await this.prisma.withAuthLookupTransaction(
        { actorUserId },
        (tx) =>
          tx.$queryRaw<DeviceRow[]>`
            SELECT user_id::text, title, body, href, endpoint, p256dh, auth, locale
            FROM public.notification_devices(${notificationIds}::uuid[])`,
      );
      return await this.send(rows.flatMap(toMessage));
    } catch (err) {
      this.logger.warn(`Phone notifications failed: ${(err as Error)?.message}`);
      return 0;
    }
  }

  /** Sends the messages and forgets the devices that no longer exist. Never throws; returns how many were accepted. */
  async send(messages: PushMessage[]): Promise<number> {
    if (!this.keys) return 0;
    const queue = messages.filter((m) => isPushEndpoint(m.endpoint));
    let accepted = 0;
    const worker = async () => {
      for (let m = queue.shift(); m; m = queue.shift()) {
        if (await this.sendOne(m, this.keys!)) accepted++;
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
    return accepted;
  }

  private async sendOne(message: PushMessage, keys: VapidKeys): Promise<boolean> {
    const { endpoint, title, body, href } = message;
    const service = new URL(endpoint).hostname;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: vapidAuthorization(endpoint, keys),
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: String(TTL_S),
        },
        body: new Uint8Array(encryptPayload(JSON.stringify({ title, body, href }), message)),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel();
      if (response.ok) return true;
      // The person turned notifications off, or the browser is gone.
      if (response.status === 404 || response.status === 410) {
        await this.removeSubscription(message.userId, endpoint);
      } else {
        this.logger.warn(`${service} refused a phone notification: ${response.status}`);
      }
    } catch (err) {
      // The address itself is a secret: only the service's name is logged.
      this.logger.warn(`Phone notification through ${service} failed: ${(err as Error).name}`);
    }
    return false;
  }
}
