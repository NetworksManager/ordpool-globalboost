import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { config } from '../config.js';
import { log } from '../lib/log.js';
import { RpcError } from '../lib/rpc.js';
import { HttpError, type ApiContext } from './context.js';
import blockRoutes from './routes/blocks.js';
import txRoutes from './routes/tx.js';
import addressRoutes from './routes/address.js';
import inscriptionRoutes from './routes/inscriptions.js';
import contentRoutes from './routes/content.js';
import networkRoutes from './routes/network.js';
import searchRoutes from './routes/search.js';
import exploreRoutes from './routes/explore.js';
import marketRoutes from './routes/market.js';
import swapRoutes from './routes/swap.js';
import siteRoutes from './routes/site.js';
import treasuryRoutes from './routes/treasury.js';
import { registerWebsocket } from './ws.js';

/** Errors as {"error": "..."} with a status that says whose fault it is. */
export function applyErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((err: FastifyError | HttpError | RpcError, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: err.message });
    if (err instanceof RpcError) {
      log.warn({ url: req.url, code: err.code, method: err.method }, `node RPC error: ${err.message}`);
      return reply.status(502).send({ error: `Node error: ${err.message}` });
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status >= 500) log.error({ url: req.url, err }, 'request failed');
    return reply.status(status).send({ error: status >= 500 ? 'Internal error' : err.message });
  });
  app.setNotFoundHandler((req, reply) => reply.status(404).send({ error: `No route for ${req.method} ${req.url}` }));
}

export async function buildServer(ctx: ApiContext, onBlock: (cb: () => void) => void) {
  const app = Fastify({
    logger: false,
    trustProxy: config.api.trustProxy,
    bodyLimit: 64 * 1024,
    routerOptions: { maxParamLength: 200 },
  });

  const origins = config.api.corsOrigins.split(',').map((s) => s.trim()).filter(Boolean);
  await app.register(cors, {
    origin: origins.includes('*') ? true : origins,
    // POST: broadcasting a signed transaction, the marketplace, and the swap page.
    methods: ['GET', 'HEAD', 'OPTIONS', 'POST'],
  });
  if (config.api.rateLimitPerMinute > 0) {
    await app.register(rateLimit, {
      max: config.api.rateLimitPerMinute,
      timeWindow: '1 minute',
      // Content and previews are cached by browsers and proxies; do not count them.
      allowList: (req) => req.url.startsWith('/content/') || req.url.startsWith('/preview/'),
    });
  }
  await app.register(websocket);

  app.addHook('onSend', async (req, reply, payload) => {
    if (req.url.startsWith('/api/') && !reply.hasHeader('Cache-Control')) reply.header('Cache-Control', 'no-cache');
    return payload;
  });

  applyErrorHandling(app);

  app.get('/healthz', async () => ({ ok: true }));
  app.get('/api', async () => ({ name: config.site.name, docs: `${config.site.publicUrl}/docs/api`, version: 'v1' }));

  await app.register(async (scope) => {
    await blockRoutes(scope);
    await txRoutes(scope, ctx);
    await addressRoutes(scope, ctx);
    await inscriptionRoutes(scope);
    await contentRoutes(scope);
    await networkRoutes(scope, ctx);
    await searchRoutes(scope, ctx);
    await exploreRoutes(scope, ctx);
    await marketRoutes(scope, ctx, onBlock);
    await swapRoutes(scope);
    await treasuryRoutes(scope);
    await siteRoutes(scope);
    registerWebsocket(scope, ctx, onBlock);
  });

  return app;
}
