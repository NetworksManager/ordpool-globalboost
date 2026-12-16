import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { latestBlocks } from './routes/blocks.js';
import { log } from '../lib/log.js';
import type { ApiContext } from './context.js';

/**
 * Live updates on /api/v1/ws. On connect the client gets the latest blocks and
 * the mempool summary; afterwards it receives {type:"blocks"} when a block is
 * indexed, {type:"mempool"} at most every few seconds, and {type:"feed"} when a
 * news inscription or OP_RETURN message enters the mempool (the live feed reloads).
 */
export function registerWebsocket(app: FastifyInstance, ctx: ApiContext, onBlock: (cb: () => void) => void) {
  const clients = new Set<WebSocket>();

  const send = (ws: WebSocket, msg: unknown) => {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg));
  };
  const broadcast = (msg: unknown) => {
    const text = JSON.stringify(msg);
    for (const ws of clients) if (ws.readyState === 1) ws.send(text);
  };

  app.get('/api/v1/ws', { websocket: true }, async (socket) => {
    clients.add(socket);
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));
    socket.on('message', (raw: Buffer) => {
      // Clients may send {"ping":1}; anything else is ignored.
      if (raw.length < 100 && raw.toString().includes('ping')) send(socket, { type: 'pong' });
    });
    try {
      send(socket, { type: 'blocks', blocks: await latestBlocks(8) });
      send(socket, { type: 'mempool', mempool: ctx.mempool.summary, recent: ctx.mempool.recent(8) });
    } catch (err) {
      log.warn({ err: (err as Error).message }, 'websocket init failed');
    }
  });

  onBlock(async () => {
    if (clients.size === 0) return;
    try {
      broadcast({ type: 'blocks', blocks: await latestBlocks(8) });
    } catch (err) {
      log.warn({ err: (err as Error).message }, 'websocket block broadcast failed');
    }
  });

  // New unconfirmed news inscriptions or OP_RETURN messages: clients reload the live feed.
  let lastFeed = 0;
  ctx.mempool.on('feed', () => {
    if (clients.size === 0) return;
    const now = Date.now();
    if (now - lastFeed < 1000) return;
    lastFeed = now;
    broadcast({ type: 'feed' });
  });

  let last = 0;
  ctx.mempool.on('update', (summary) => {
    if (clients.size === 0) return;
    const now = Date.now();
    if (now - last < 2000) return;
    last = now;
    broadcast({ type: 'mempool', mempool: summary, recent: ctx.mempool.recent(8) });
  });

  // Keep idle connections open through proxies.
  setInterval(() => {
    for (const ws of clients) if (ws.readyState === 1) ws.ping();
  }, 30_000).unref();
}
