/**
 * The swap API as a browser sees it. SimpleSwap and Biconomy are stand-ins, so
 * no request leaves the machine. The notice board part needs PostgreSQL and
 * runs only when TEST_DATABASE_URL names a database that may be used for tests
 * (it works in a schema of its own, next to the marketplace tests):
 *
 *   TEST_DATABASE_URL=postgres://ordpool:ordpool@127.0.0.1:5432/ordpool_test npm test
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import { SimpleSwap } from '../src/lib/simpleswap.js';
import { Biconomy } from '../src/lib/biconomy.js';

const KEY = 'a485207e-b456-4621-b01b-81eb2554904f';
const dbUrl = process.env.TEST_DATABASE_URL;
if (dbUrl) {
  // Before anything loads the database module: the board tests use a schema of their own,
  // so the marketplace tests can wipe theirs at the same time.
  const own = new URL(dbUrl);
  own.searchParams.set('options', '-c search_path=swap_board_test');
  process.env.DATABASE_URL = own.toString();
}
const v = JSON.parse(readFileSync(new URL('./fixtures/burner-swap-vectors.json', import.meta.url), 'utf8'));
const EXCHANGE = { id: 'abc123def', status: 'waiting', tickerFrom: 'btc', networkFrom: 'btc', tickerTo: 'usdt', networkTo: 'eth', amountFrom: '0.01', amountTo: '612.5', addressFrom: 'bc1qdeposit', addressTo: '0x52908400098527886E0F7030069857D2E4169EE7' };

interface Seen { method: string; url: URL; headers: Record<string, string>; body: any }
const seen: Seen[] = [];
/** Stands in for api.simpleswap.io and api.biconomy.com. */
const fakeFetch = (async (input: URL | string, init: RequestInit = {}) => {
  const url = new URL(String(input));
  const req: Seen = { method: init.method ?? 'GET', url, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
  seen.push(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  if (url.host === 'api.biconomy.com') {
    if (url.pathname === '/api/v3/tickers') return json({ code: 0, data: [{ symbol: 'BSTY_USDT', last: '0.0185', vol: '4100', deal: '75', change: '0.02', buy: '0.018', sell: '0.019' }] });
    return json({ code: 0, data: { asks: [['0.019', '500'], ['0.020', '1000']], bids: [['0.018', '300']] } });
  }
  if (req.headers['x-api-key'] !== KEY) return json({ message: 'Wrong API key' }, 401);
  if (url.pathname === '/v3/currencies') return json({ result: [{ name: 'Bitcoin', ticker: 'btc', network: 'btc' }, { name: 'Tether', ticker: 'usdt', network: 'eth' }] });
  if (url.pathname === '/v3/pairs/btc/btc') return json({ result: { 'btc:btc': ['usdt:eth'] } });
  if (url.pathname === '/v3/ranges') return json({ result: { min: '0.0005', max: null } });
  if (url.pathname === '/v3/estimates') return json({ result: { estimatedAmount: '612.5' } });
  if (url.pathname === '/v3/exchanges' && req.method === 'POST') return json({ result: { ...EXCHANGE, addressTo: req.body.addressTo } });
  if (url.pathname === '/v3/exchanges/abc123def') return json({ result: EXCHANGE });
  return json({ message: 'Exchange not found' }, 404);
}) as typeof fetch;

async function build(options: { apiKey?: string; board?: boolean; forwardClientIp?: boolean; maxOpenOffers?: number; now?: () => number } = {}): Promise<FastifyInstance> {
  const { applyErrorHandling } = await import('../src/api/server.js');
  const { default: swapRoutes } = await import('../src/api/routes/swap.js');
  const { default: siteRoutes } = await import('../src/api/routes/site.js');
  const app = Fastify({ trustProxy: true });
  applyErrorHandling(app);
  await swapRoutes(app, {
    simpleswap: new SimpleSwap({ apiUrl: 'https://api.simpleswap.io', apiKey: options.apiKey ?? KEY, fetch: fakeFetch }),
    biconomy: new Biconomy({ apiUrl: 'https://api.biconomy.com', symbol: 'BSTY_USDT', fetch: fakeFetch }),
    board: options.board ?? false,
    forwardClientIp: options.forwardClientIp ?? false,
    maxOpenOffers: options.maxOpenOffers ?? 500,
    now: options.now ?? Date.now,
  });
  await siteRoutes(app);
  return app;
}
const call = (app: FastifyInstance) => ({
  get: async (path: string, headers: Record<string, string> = {}) => {
    const r = await app.inject({ method: 'GET', url: `/api/v1${path}`, headers });
    return { status: r.statusCode, body: r.json(), text: r.body, headers: r.headers };
  },
  post: async (path: string, payload: unknown, headers: Record<string, string> = {}) => {
    const r = await app.inject({ method: 'POST', url: `/api/v1${path}`, payload: payload as object, headers });
    return { status: r.statusCode, body: r.json(), text: r.body };
  },
});

describe('swap API: SimpleSwap through the explorer', () => {
  let app: FastifyInstance;
  let api: ReturnType<typeof call>;
  beforeAll(async () => {
    app = await build();
    api = call(app);
  });
  afterAll(() => app.close());

  it('lists currencies and pairs, and the key never reaches the browser', async () => {
    const c = await api.get('/swap/currencies');
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ provider: 'simpleswap', fiat: false, total: 2 });
    expect(c.body.currencies[0]).toMatchObject({ ticker: 'btc', network: 'btc', name: 'Bitcoin' });
    expect(c.headers['cache-control']).toBe('public, max-age=300');
    const p = await api.get('/swap/pairs?from=btc:btc');
    expect(p.body).toEqual({ from: 'btc:btc', fixed: false, to: ['usdt:eth'] });
    expect(c.text + p.text).not.toContain(KEY);
    expect((await api.get('/swap/pairs?from=bitcoin')).status).toBe(400);
  });

  it('estimates, creates an exchange and follows it', async () => {
    const e = await api.get('/swap/estimate?from=btc:btc&to=usdt:eth&amount=0.01');
    expect(e.body).toEqual({ estimatedAmount: '612.5', rateId: null, validUntil: null, min: '0.0005', max: null, note: null });
    expect((await api.get('/swap/estimate?from=btc:btc&to=usdt:eth&amount=lots')).body.error).toMatch(/Enter an amount/);

    const made = await api.post('/swap/exchanges', { from: 'btc:btc', to: 'usdt:eth', amount: '0.01', addressTo: EXCHANGE.addressTo, refundAddress: 'bc1qrefund' }, { 'x-forwarded-for': '203.0.113.9' });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ id: 'abc123def', status: 'waiting', from: { depositAddress: 'bc1qdeposit', amount: '0.01' }, to: { address: EXCHANGE.addressTo } });
    const post = seen.filter((r) => r.method === 'POST').at(-1)!;
    expect(post.body).toMatchObject({ tickerFrom: 'btc', networkTo: 'eth', amount: '0.01', addressTo: EXCHANGE.addressTo, userRefundAddress: 'bc1qrefund', fixed: false });
    // By default SimpleSwap is not told who is asking.
    expect(post.headers).not.toHaveProperty('x-client-ip');

    expect((await api.post('/swap/exchanges', { from: 'btc:btc', to: 'usdt:eth', amount: '0.01' })).body.error).toMatch(/Enter the address/);
    expect((await api.post('/swap/exchanges', { from: 'btc:btc', to: 'usdt:eth', amount: '0.01', addressTo: '<img src=x>' })).status).toBe(400);

    expect((await api.get('/swap/exchanges/abc123def')).body).toMatchObject({ id: 'abc123def', status: 'waiting' });
    expect((await api.get('/swap/exchanges/nosuchid')).status).toBe(404);
    expect((await api.get('/swap/exchanges/..%2F..%2Fcurrencies')).status).toBe(400);
  });

  it('passes the visitor\'s address on only when the operator switched that on', async () => {
    const forwarding = await build({ forwardClientIp: true });
    await call(forwarding).post('/swap/exchanges', { from: 'btc:btc', to: 'usdt:eth', amount: '0.01', addressTo: EXCHANGE.addressTo }, { 'x-forwarded-for': '203.0.113.9' });
    expect(seen.filter((r) => r.method === 'POST').at(-1)!.headers['x-client-ip']).toBe('203.0.113.9');
    await forwarding.close();
  });

  it('answers 501 in words when no key is set, and 502 when the key is wrong', async () => {
    const off = await build({ apiKey: '' });
    const r = await call(off).get('/swap/currencies');
    expect(r.status).toBe(501);
    expect(r.body.error).toBe('Swaps through SimpleSwap are not set up on this explorer.');
    await off.close();
    const wrong = await build({ apiKey: 'not-the-key' });
    const w = await call(wrong).get('/swap/currencies');
    expect(w.status).toBe(502);
    expect(w.text).not.toContain('not-the-key');
    await wrong.close();
  });

  it('shows the BSTY market and what an amount would buy against the book', async () => {
    const m = await api.get('/swap/bsty-market?spend=19.5');
    expect(m.status).toBe(200);
    expect(m.body).toMatchObject({ exchange: 'biconomy', available: true, symbol: 'BSTY_USDT', last: 0.0185, ask: 0.019, depth: { askBase: 1500, bidBase: 300 } });
    expect(m.body.buy.base).toBeCloseTo(1000, 6);
    expect(m.body.buy.filled).toBe(true);
    expect(m.body.tradeUrl).toMatch(/^https:\/\//);
    const big = await api.get('/swap/bsty-market?spend=1000&sell=1000');
    expect(big.body.buy.filled).toBe(false);
    expect(big.body.sell.filled).toBe(false);
    expect((await api.get('/swap/bsty-market?spend=abc')).body.buy).toBeNull();
  });

  it('says what is switched on, without anything secret', async () => {
    const s = await api.get('/site');
    expect(s.status).toBe(200);
    expect(s.body.release).toBe(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    expect(s.body.burner.url).toBe('https://burner.globalboost.ai/');
    expect(s.body.swap).toMatchObject({ board: { trust: 'trustless' }, simpleswap: { trust: 'third-party' }, biconomy: { trust: 'exchange', symbol: 'BSTY_USDT' } });
    expect(s.body.privacy).toEqual({ accessLog: false, swapForwardsAddress: false, onionUrl: null });
    expect(s.text).not.toMatch(/key/i);
  });

  it('answers 501 for the board when it is turned off', async () => {
    expect((await api.get('/swap/offers')).status).toBe(501);
    expect((await api.post('/swap/offers', { offer: v.bstyForBtc.offer })).status).toBe(501);
    expect((await api.get('/swap/offers/1')).status).toBe(501);
  });
});

describe('site settings', () => {
  it('only hands out web addresses that are safe to link to', async () => {
    const { webAddress, siteInfo } = await import('../src/api/routes/site.js');
    expect(webAddress('https://burner.globalboost.ai')).toBe('https://burner.globalboost.ai/');
    expect(webAddress('https://example.org/wallet/#/x?y=1')).toBe('https://example.org/wallet/');
    expect(webAddress('http://localhost:5174/')).toBe('http://localhost:5174/');
    expect(webAddress('http://abcdefabcdef.onion')).toBe('http://abcdefabcdef.onion/');
    for (const bad of ['javascript:alert(1)', 'http://example.org/', 'burner', '']) expect(webAddress(bad)).toBeNull();
    const { config } = await import('../src/config.js');
    const custom = siteInfo({ ...config, burner: { url: 'javascript:alert(1)' }, privacy: { accessLog: true, onionUrl: 'http://abcdefabcdef.onion' } });
    expect(custom.burner.url).toBe('https://burner.globalboost.ai/');
    expect(custom.privacy).toMatchObject({ accessLog: true, onionUrl: 'http://abcdefabcdef.onion/' });
  });
});

describe.skipIf(!dbUrl)('swap API: the notice board (PostgreSQL)', () => {
  let app: FastifyInstance;
  let api: ReturnType<typeof call>;
  let db: typeof import('../src/db/index.js');
  let now = v.now * 1000;
  let id = 0;
  let token = '';

  beforeAll(async () => {
    const setup = new (await import('pg')).default.Client({ connectionString: dbUrl });
    await setup.connect();
    await setup.query('DROP SCHEMA IF EXISTS swap_board_test CASCADE');
    await setup.query('CREATE SCHEMA swap_board_test');
    await setup.end();
    db = await import('../src/db/index.js');
    await db.migrate();
    app = await build({ board: true, now: () => now, maxOpenOffers: 3 });
    api = call(app);
  });
  afterAll(async () => {
    await app?.close();
    await db?.pool.end();
  });

  it('starts empty', async () => {
    expect((await api.get('/swap/offers')).body).toEqual({ total: 0, page: 0, limit: 24, items: [] });
  });

  it('puts an offer made in the burner on the board', async () => {
    const r = await api.post('/swap/offers', { offer: `https://burner.globalboost.ai/#/swap/o/${v.bstyForBtc.offer}` });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      status: 'open', hash: 'a1'.repeat(32), answers: 0, offer: v.bstyForBtc.offer, expires: v.now + 7 * 86400,
      give: { net: 'bsty', ticker: 'BSTY', name: 'GlobalBoost', amount: 500_00000000 },
      want: { net: 'btc', ticker: 'BTC', amount: 25_000 },
    });
    expect(r.body.manageToken).toMatch(/^[0-9a-f]{48}$/);
    id = r.body.id;
    token = r.body.manageToken;
    // Only the hash of the manage code is kept.
    const row = await db.one('SELECT manage_hash, payload FROM swap_offers WHERE id = $1', [id]);
    expect(row.manage_hash).not.toBe(token);
    expect(row.payload).toBe(v.bstyForBtc.offer);
  });

  it('refuses the same offer twice, and offers the burner would refuse', async () => {
    const again = await api.post('/swap/offers', { offer: v.bstyForBtc.offer });
    expect(again.status).toBe(409);
    expect((await api.post('/swap/offers', { offer: v.expired.offer })).body.error).toMatch(/expired/);
    expect((await api.post('/swap/offers', { offer: v.btcForLtc.offer })).body.error).toMatch(/exactly one side/);
    expect((await api.post('/swap/offers', { offer: 'hello' })).status).toBe(400);
    expect((await api.post('/swap/offers', {})).status).toBe(400);
  });

  it('lists and filters by what the maker gives and wants', async () => {
    expect((await api.post('/swap/offers', { offer: v.ltcForBsty.offer })).status).toBe(200);
    expect((await api.post('/swap/offers', { offer: v.bstyForDoge.offer })).status).toBe(200);
    const all = await api.get('/swap/offers?sort=newest');
    expect(all.body.total).toBe(3);
    expect(all.body.items.map((o: any) => `${o.give.net}>${o.want.net}`)).toEqual(['bsty>doge', 'ltc>bsty', 'bsty>btc']);
    const selling = await api.get('/swap/offers?give=bsty');
    expect(selling.body.items.map((o: any) => o.want.net).sort()).toEqual(['btc', 'doge']);
    expect((await api.get('/swap/offers?want=bsty')).body.items).toHaveLength(1);
    expect((await api.get('/swap/offers?give=bsty&want=btc')).body.items[0].id).toBe(id);
    expect((await api.get('/swap/offers?give=eth')).status).toBe(400);
    expect((await api.get('/swap/offers?sort=cheapest')).status).toBe(400);
    expect((await api.get(`/swap/offers/${id}`)).body).toMatchObject({ id, open: true });
    expect((await api.get('/swap/offers/999999')).status).toBe(404);
  });

  it('is full at the limit the operator set', async () => {
    const r = await api.post('/swap/offers', { offer: v.bstyForBtc.offer.replace(/^o/, 'o') });
    // Three are open and three is the limit: even a new offer is turned away (this one is a repeat, and the limit comes first).
    expect(r.status).toBe(503);
    expect(r.body.error).toMatch(/full/);
  });

  it('takes a taker\'s answer and shows it to the maker only', async () => {
    now += 60_000;
    const a = await api.post(`/swap/offers/${id}/answers`, { answer: `https://burner.globalboost.ai/#/swap/t/${v.answer}` });
    expect(a.status).toBe(200);
    expect(a.body).toEqual({ id, received: true });
    // Sent twice, kept once.
    await api.post(`/swap/offers/${id}/answers`, { answer: v.answer });
    expect((await api.get(`/swap/offers/${id}`)).body.answers).toBe(1);
    // The public view has the count, not the answers.
    expect((await api.get(`/swap/offers/${id}`)).text).not.toContain(v.answer);

    expect((await api.post(`/swap/offers/${id}/answers/read`, { token: 'wrong' })).status).toBe(403);
    expect((await api.post(`/swap/offers/${id}/answers/read`, {})).status).toBe(403);
    const mine = await api.post(`/swap/offers/${id}/answers/read`, { token });
    expect(mine.status).toBe(200);
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0]).toMatchObject({ answer: v.answer, usable: true, takerRefund: v.now + 60 + 12 * 3600 });
  });

  it('refuses answers that do not belong to the offer', async () => {
    expect((await api.post(`/swap/offers/${id}/answers`, { answer: v.answerOther })).body.error).toMatch(/another offer/);
    expect((await api.post(`/swap/offers/${id}/answers`, { answer: v.answerChanged })).body.error).toMatch(/changes something/);
    expect((await api.post(`/swap/offers/${id}/answers`, { answer: v.bstyForBtc.offer })).status).toBe(400);
    expect((await api.post('/swap/offers/999999/answers', { answer: v.answer })).status).toBe(404);
  });

  it('marks an answer that has become too old to start', async () => {
    now += 10 * 3600_000;
    const mine = await api.post(`/swap/offers/${id}/answers/read`, { token });
    expect(mine.body.items[0].usable).toBe(false);
    expect((await api.post(`/swap/offers/${id}/answers`, { answer: v.answer })).body.error).toMatch(/too old/);
  });

  it('closes an offer with its manage code only', async () => {
    expect((await api.post(`/swap/offers/${id}/close`, { token: 'wrong' })).status).toBe(403);
    expect((await api.post(`/swap/offers/${id}/close`, { token })).body).toEqual({ id, status: 'closed' });
    expect((await api.get('/swap/offers')).body.total).toBe(2);
    expect((await api.get(`/swap/offers/${id}`)).body).toMatchObject({ status: 'closed', open: false });
    expect((await api.post(`/swap/offers/${id}/answers`, { answer: v.answer })).status).toBe(409);
    // The maker can still read what came in.
    expect((await api.post(`/swap/offers/${id}/answers/read`, { token })).body.items).toHaveLength(1);
  });

  it('stops showing offers when they expire, without anybody closing them', async () => {
    now = (v.now + 8 * 86400) * 1000;
    expect((await api.get('/swap/offers')).body.total).toBe(0);
    const other = await db.one("SELECT id FROM swap_offers WHERE status = 'open' LIMIT 1");
    expect((await api.get(`/swap/offers/${other.id}`)).body.open).toBe(false);
    expect((await api.post(`/swap/offers/${other.id}/answers`, { answer: v.answerOther })).status).toBe(409);
  });
});
