import cluster, { type Worker } from 'node:cluster';
import { availableParallelism, totalmem } from 'node:os';

/** Memory kept for each web process. */
const WORKER_MEMORY_BYTES = 384 * 1024 * 1024;
/** Each process costs memory even when idle; more than this only by WEB_WORKERS. */
const DEFAULT_MAX_WORKERS = 2;
const MAX_WORKERS = 16;
/** A process that dies this soon after starting never worked. */
const START_FAILURE_MS = 5_000;
const MAX_START_FAILURES = 5;
const RESTART_DELAY_MS = 500;
/** Open requests get this long to finish at shutdown. */
const SHUTDOWN_GRACE_MS = 10_000;

/** Number of web processes: WEB_WORKERS when set, otherwise by the processors and memory this container has. */
export function workerCount(
  env: NodeJS.ProcessEnv,
  processors = availableParallelism(),
  memoryBytes = Math.min(process.constrainedMemory() || Infinity, totalmem()),
): number {
  const raw = env.WEB_WORKERS?.trim();
  if (raw) {
    const wanted = Number(raw);
    if (Number.isInteger(wanted) && wanted >= 1 && wanted <= MAX_WORKERS) return wanted;
    console.warn(`[web] WEB_WORKERS must be a whole number from 1 to ${MAX_WORKERS}; ignored.`);
  }
  const byMemory = Math.floor(memoryBytes / WORKER_MEMORY_BYTES);
  return Math.max(1, Math.min(processors, byMemory, DEFAULT_MAX_WORKERS));
}

/** Runs `count` web processes on one port, replaces one that dies and stops them together. */
export function superviseWorkers(count: number): void {
  // Even turns between the processes on every system (Windows leaves it to the system otherwise).
  cluster.schedulingPolicy = cluster.SCHED_RR;
  let stopping = false;
  let startFailures = 0;

  const alive = (): Worker[] =>
    Object.values(cluster.workers ?? {}).filter((w): w is Worker => w !== undefined && !w.isDead());

  const start = () => {
    const startedAt = Date.now();
    cluster.fork().once('exit', (code, signal) => {
      if (stopping) {
        if (alive().length === 0) process.exit(0);
        return;
      }
      startFailures = Date.now() - startedAt < START_FAILURE_MS ? startFailures + 1 : 0;
      console.error(`[web] A web process stopped (${signal ?? code}); starting another.`);
      if (startFailures >= MAX_START_FAILURES) {
        console.error('[web] The web processes do not start; giving up.');
        for (const worker of alive()) worker.process.kill('SIGKILL');
        process.exit(1);
      }
      setTimeout(() => {
        if (!stopping) start();
      }, RESTART_DELAY_MS);
    });
  };

  const stop = () => {
    if (stopping) return;
    stopping = true;
    if (alive().length === 0) process.exit(0);
    for (const worker of alive()) worker.process.kill('SIGTERM');
    setTimeout(() => {
      for (const worker of alive()) worker.process.kill('SIGKILL');
      process.exit(0);
    }, SHUTDOWN_GRACE_MS);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  for (let i = 0; i < count; i += 1) start();
  console.warn(`[web] ${count} web processes`);
}
