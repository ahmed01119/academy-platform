import { Inject, Injectable, Logger, Optional, type OnModuleDestroy } from '@nestjs/common';
import { type Observable, Subject, filter, map } from 'rxjs';
import Redis from 'ioredis';
import { AppConfigService } from '../../config/app-config.service';

/**
 * What changed, never the data itself: the page that receives it reloads through the usual authorised API, so a
 * live connection never carries anything its user could not read (owner decision 2026-11-29: everyone sees new
 * notifications and academy applications at the same time).
 */
export type RealtimeEventType =
  /** A notification was created for this user. */
  | 'notification'
  /** An academy application was submitted, reviewed or answered (platform staff). */
  | 'applications';

interface RealtimeMessage {
  userIds: string[];
  type: RealtimeEventType;
}

const CHANNEL = 'sportexus:realtime';

/**
 * Pushes "something changed" events to the users' open pages (`GET /v1/realtime/stream`). With Redis the events go
 * through a pub/sub channel, so every API instance reaches its own connections; without Redis (or while it is down)
 * they are delivered on this instance only, and the pages' periodic refresh covers the rest.
 */
@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly events = new Subject<RealtimeMessage>();
  /** Emits once when this instance is shutting down: open streams end, and the pages reconnect to another one. */
  readonly closing = new Subject<void>();
  private publisher: Redis | null = null;
  private subscriber: Redis | null = null;
  private redisReady = false;

  constructor(@Optional() @Inject(AppConfigService) config?: AppConfigService) {
    const url = config?.redisUrl;
    if (!url || process.env.NODE_ENV === 'test' || process.env.VITEST) return;
    try {
      const options = { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1 };
      this.publisher = new Redis(url, options);
      this.subscriber = new Redis(url, { ...options, enableOfflineQueue: true });
      for (const client of [this.publisher, this.subscriber]) {
        client.on('error', (err) => {
          if (this.redisReady)
            this.logger.warn(`Realtime Redis error (${err.message}); local only.`);
          this.redisReady = false;
        });
      }
      this.subscriber.on('message', (_channel, raw: string) => {
        try {
          this.events.next(JSON.parse(raw) as RealtimeMessage);
        } catch {
          // A malformed message is ignored.
        }
      });
      this.subscriber.on('ready', () => {
        void this.subscriber?.subscribe(CHANNEL).then(
          () => {
            this.redisReady = true;
          },
          () => {
            this.redisReady = false;
          },
        );
      });
      void this.publisher.connect().catch(() => undefined);
      void this.subscriber.connect().catch(() => undefined);
    } catch (err) {
      this.logger.warn(`Realtime Redis unavailable (${(err as Error).message}); local only.`);
      this.publisher = null;
      this.subscriber = null;
    }
  }

  /** Tells these users' open pages that something changed. Never throws. */
  publish(userIds: string[], type: RealtimeEventType): void {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (!unique.length) return;
    const message: RealtimeMessage = { userIds: unique, type };
    if (this.publisher && this.redisReady) {
      this.publisher
        .publish(CHANNEL, JSON.stringify(message))
        .catch(() => this.events.next(message));
      return;
    }
    this.events.next(message);
  }

  /** The events of one user. */
  streamFor(userId: string): Observable<RealtimeEventType> {
    return this.events.pipe(
      filter((m) => m.userIds.includes(userId)),
      map((m) => m.type),
    );
  }

  async onModuleDestroy(): Promise<void> {
    this.closing.next();
    this.closing.complete();
    this.events.complete();
    await Promise.all(
      [this.publisher, this.subscriber].map((c) => c?.quit().catch(() => undefined)),
    );
  }
}
