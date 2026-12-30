import cluster from 'node:cluster';
import http, { type RequestListener, type Server } from 'node:http';
import path from 'node:path';
import { proxyApiRequest } from './api-proxy';
import { superviseWorkers, workerCount } from './web-workers';

/**
 * Entry point of the production web image: Next's standalone server in one or more processes, with the `/v1` calls
 * proxied to the API before they reach Next. Compiled by tsconfig.server.json to `.next/web-server/`, below Next's
 * `server.js`.
 */
const NEXT_SERVER = process.env.NEXT_SERVER_FILE || path.resolve(__dirname, '../../../server.js');

/** Next's `server.js` creates its own HTTP server; the first one created gets the proxy in front of Next's listener. */
function putProxyInFront(): void {
  const createServer = http.createServer;
  const withProxy = (...args: unknown[]): Server => {
    http.createServer = createServer;
    const listenerAt = args.findIndex((arg) => typeof arg === 'function');
    const next = args[listenerAt] as RequestListener | undefined;
    if (next) {
      const listener: RequestListener = (req, res) => {
        if (!proxyApiRequest(req, res)) next(req, res);
      };
      args[listenerAt] = listener;
    }
    const server = (createServer as (...a: unknown[]) => Server)(...args);
    endLiveStreamsAtShutdown(server);
    return server;
  };
  http.createServer = withProxy as typeof http.createServer;
}

/** Next waits for every open request, and a live stream never ends by itself: browsers reopen it on the new release. */
function endLiveStreamsAtShutdown(server: Server): void {
  const live = new Set<http.ServerResponse>();
  server.on('request', (req: http.IncomingMessage, res: http.ServerResponse) => {
    if (!req.url?.startsWith('/v1/realtime/stream')) return;
    live.add(res);
    res.on('close', () => live.delete(res));
  });
  process.on('SIGTERM', () => {
    for (const res of live) res.end();
  });
}

const count = workerCount(process.env);
if (cluster.isPrimary && count > 1) {
  superviseWorkers(count);
} else {
  putProxyInFront();
  void import(NEXT_SERVER);
}
