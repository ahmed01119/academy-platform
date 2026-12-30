import type { Server } from 'node:http';
import type { LoggerService } from '@nestjs/common';

/**
 * Idle connections are kept longer than the proxies in front of the API keep theirs (about 60 s). With Node's 5 s
 * default the API could close a connection at the very moment a proxy reuses it, and the user got a 502.
 */
export const KEEP_ALIVE_TIMEOUT_MS = 75_000;
/** How long requests still being answered may take to finish once the platform asks the process to stop. */
export const SHUTDOWN_GRACE_MS = 25_000;

type HttpServer = Pick<
  Server,
  'keepAliveTimeout' | 'headersTimeout' | 'closeIdleConnections' | 'closeAllConnections'
>;

export function configureHttpServer(server: HttpServer): void {
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = KEEP_ALIVE_TIMEOUT_MS + 5_000;
}

/**
 * A deploy or restart sends SIGTERM. Nest then ends the live streams, stops accepting connections and waits for the
 * open requests; meanwhile connections are closed as they become idle, and any still open after the grace period are
 * cut so the process always ends.
 */
export function installShutdownDrain(
  server: HttpServer,
  proc: Pick<NodeJS.Process, 'once'> = process,
): void {
  let draining = false;
  const drain = () => {
    if (draining) return;
    draining = true;
    setInterval(() => server.closeIdleConnections(), 250).unref();
    setTimeout(() => server.closeAllConnections(), SHUTDOWN_GRACE_MS).unref();
  };
  proc.once('SIGTERM', drain);
  proc.once('SIGINT', drain);
}

/**
 * One forgotten promise must not take every academy down: Node ends the process on an unhandled rejection by default.
 * It is logged and the API goes on. An uncaught exception leaves the process in an unknown state, so it is logged and
 * the process ends for the host to start a fresh one.
 */
export function installProcessGuards(
  logger: Pick<LoggerService, 'error'>,
  proc: Pick<NodeJS.Process, 'on' | 'exit'> = process,
): void {
  proc.on('unhandledRejection', (reason) => {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    logger.error(`Unhandled promise rejection: ${err.message}`, err.stack);
  });
  proc.on('uncaughtException', (err) => {
    logger.error(`Uncaught exception, restarting: ${err.message}`, err.stack);
    proc.exit(1);
  });
}
