import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureHttpServer,
  installProcessGuards,
  installShutdownDrain,
  SHUTDOWN_GRACE_MS,
} from './server-lifecycle';

const httpServer = () => ({
  keepAliveTimeout: 5_000,
  headersTimeout: 60_000,
  closeIdleConnections: vi.fn(),
  closeAllConnections: vi.fn(),
});

describe('server lifecycle', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('keeps idle connections longer than the proxies in front', () => {
    const server = httpServer();
    configureHttpServer(server);
    expect(server.keepAliveTimeout).toBeGreaterThan(60_000);
    expect(server.headersTimeout).toBeGreaterThan(server.keepAliveTimeout);
  });

  it('on SIGTERM closes connections as they become idle, and all of them after the grace period', () => {
    const server = httpServer();
    const proc = new EventEmitter();
    installShutdownDrain(server, proc as unknown as NodeJS.Process);
    vi.advanceTimersByTime(60_000);
    expect(server.closeIdleConnections).not.toHaveBeenCalled();

    proc.emit('SIGTERM');
    proc.emit('SIGINT');
    vi.advanceTimersByTime(1_000);
    expect(server.closeIdleConnections).toHaveBeenCalledTimes(4);
    expect(server.closeAllConnections).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SHUTDOWN_GRACE_MS);
    expect(server.closeAllConnections).toHaveBeenCalledTimes(1);
  });

  it('logs a forgotten rejection and goes on; an uncaught exception ends the process', () => {
    const proc = Object.assign(new EventEmitter(), { exit: vi.fn() });
    const logger = { error: vi.fn() };
    installProcessGuards(logger, proc as unknown as NodeJS.Process);

    proc.emit('unhandledRejection', new Error('lost'));
    proc.emit('unhandledRejection', 'text');
    expect(logger.error).toHaveBeenCalledTimes(2);
    expect(proc.exit).not.toHaveBeenCalled();

    proc.emit('uncaughtException', new Error('broken'));
    expect(proc.exit).toHaveBeenCalledWith(1);
  });
});
