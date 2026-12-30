import { Controller, Inject, Sse, UseGuards, type MessageEvent } from '@nestjs/common';
import { type Observable, interval, map, merge, takeUntil, timer } from 'rxjs';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/auth-user.decorator';
import { RealtimeService } from './realtime.service';

/** Keeps proxies from closing a quiet connection. */
const HEARTBEAT_MS = 25_000;
/**
 * A stream ends after this long and the page opens a new one, so the sign-in is checked again regularly (a stream
 * carries no data, but a signed-out or suspended user should stop receiving even "something changed").
 */
const STREAM_LIFETIME_MS = 10 * 60_000;

@Controller('realtime')
@UseGuards(JwtAuthGuard)
export class RealtimeController {
  constructor(@Inject(RealtimeService) private readonly realtime: RealtimeService) {}

  /** Server-sent events: `notification` and `applications`, plus a `ping` heartbeat. */
  @Sse('stream')
  stream(@CurrentUser('id') userId: string): Observable<MessageEvent> {
    const end = merge(timer(STREAM_LIFETIME_MS), this.realtime.closing);
    return merge(
      this.realtime.streamFor(userId).pipe(map((type) => ({ type, data: { type } }))),
      interval(HEARTBEAT_MS).pipe(map(() => ({ type: 'ping', data: {} }))),
    ).pipe(takeUntil(end));
  }
}
