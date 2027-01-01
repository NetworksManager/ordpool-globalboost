/**
 * The treasury desk as a buyer and as the operator see it. SimpleSwap is a
 * stand-in, so no request leaves the machine, and the chain is a few rows put
 * into the explorer's own tables. Needs PostgreSQL and runs only when
 * TEST_DATABASE_URL names a database that may be used for tests (it works in a
 * schema of its own, next to the other API tests):
 *
 *   TEST_DATABASE_URL=postgres://ordpool:ordpool@127.0.0.1:5432/ordpool_test npm test
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { SimpleSwap } from '../src/lib/simpleswap.js';
import { deskSettings, type DeskConfig } from '../src/lib/treasury.js';

const KEY = 'a485207e-b456-4621-b01b-81eb2554904f';
const FIAT_KEY = '470560ec-2a89-47f3-bb7d-156d79f0e824';
const TOKEN = 'desk-token-for-tests-0123456789';
const DESK_ADDRESS = 'ltc1qtreasuryaddressxxxxxxxxxxxxxxxxxxxxxx';
const BUYER = 'gb1qbuyeraddressxxxxxxxxxxxxxxxxxxxxxxxxxxx';
const CONFIG: DeskConfig = { enabled: true, open: true, card: true, name: 'GlobalBoost', intake: 'ltc:ltc', address: DESK_ADDRESS, extraId: '', rate: '2500', min: '0.05', max: '5', hours: 12, contact: 'desk@example.com', adminToken: TOKEN };

const dbUrl = process.env.TEST_DATABASE_URL;
if (dbUrl) {
  // Before anything loads the database module: a schema of its own, so the other API tests can wipe theirs.
  const own = new URL(dbUrl);
  own.searchParams.set('options', '-c search_path=treasury_test');
  process.env.DATABASE_URL = own.toString();
}

interface Seen { method: string; url: URL; key: string; body: any }
const seen: Seen[] = [];
/** The exchanges the stand-in has made, and which key made each. */
const exchanges = new Map<string, { fiat: boolean; status: string; amountTo: string; body: any }>();
let away = false;

/** Stands in for api.simpleswap.io: card payments with the fiat key, coins with the other one. */
const fakeFetch = (async (input: URL | string, init: RequestInit = {}) => {
  const url = new URL(String(input));
  const key = (init.headers as Record<string, string>)['x-api-key'];
  const req: Seen = { method: init.method ?? 'GET', url, key, body: init.body ? JSON.parse(String(init.body)) : undefined };
  seen.push(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  if (away) return json({ message: 'Service unavailable' }, 503);
  if (key !== KEY && key !== FIAT_KEY) return json({ message: 'Wrong API key' }, 401);
  const fiat = key === FIAT_KEY;
  const coins = [{ name: 'Bitcoin', ticker: 'btc', network: 'btc' }, { name: 'Litecoin', ticker: 'ltc', network: 'ltc' }];
  if (url.pathname === '/v3/currencies') return json({ result: fiat ? [{ name: 'US Dollar', ticker: 'usd', network: 'usd', isFiat: true }, ...coins] : coins });
  if (url.pathname === '/v3/ranges') return json({ result: { min: url.searchParams.get('tickerFrom') === 'usd' ? '30' : '0.0002', max: null } });
  if (url.pathname === '/v3/estimates') {
    const amount = Number(url.searchParams.get('amount'));
    // A dollar buys 1/80 LTC, a bitcoin 800 LTC.
    const ltc = url.searchParams.get('tickerFrom') === 'usd' ? amount / 80 : amount * 800;
    return json({ result: { estimatedAmount: String(ltc), rateId: null, validUntil: null } });
  }
  if (url.pathname === '/v3/exchanges' && req.method === 'POST') {
    const id = `ex${exchanges.size + 1}abc`;
    exchanges.set(id, { fiat, status: 'waiting', amountTo: '', body: req.body });
    return json({ result: { id, status: 'waiting', type: 'floating', tickerFrom: req.body.tickerFrom, networkFrom: req.body.networkFrom, tickerTo: 'ltc', networkTo: 'ltc', expectedAmount: req.body.amount, amountFrom: '0', amountTo: '', addressFrom: fiat ? null : 'bc1qdepositaddressxxxxxxxxxxxxxxxxxxxxxxxxxx', addressTo: req.body.addressTo, redirectUrl: fiat ? `https://pay.example.com/o/${id}` : null } });
  }
  const m = /^\/v3\/exchanges\/([A-Za-z0-9]+)$/.exec(url.pathname);
  const x = m && exchanges.get(m[1]);
  // An exchange is only there for the key that made it.
  if (m && x && x.fiat === fiat) return json({ result: { id: m[1], status: x.status, tickerFrom: x.body.tickerFrom, networkFrom: x.body.networkFrom, tickerTo: 'ltc', networkTo: 'ltc', expectedAmount: x.body.amount, amountFrom: x.status === 'waiting' ? '0' : x.body.amount, amountTo: x.amountTo, addressFrom: fiat ? null : 'bc1qdepositaddressxxxxxxxxxxxxxxxxxxxxxxxxxx', addressTo: x.body.addressTo, redirectUrl: fiat ? `https://pay.example.com/o/${m[1]}` : null } });
  return json({ message: 'Exchange not found' }, 404);
}) as typeof fetch;

let tip = 1000;
let clock = 1_700_000_000_000;

async function build(config: DeskConfig | null): Promise<FastifyInstance> {
  const { applyErrorHandling } = await import('../src/api/server.js');
  const { default: treasuryRoutes } = await import('../src/api/routes/treasury.js');
  const app = Fastify({ trustProxy: true });
  applyErrorHandling(app);
  // The clock moves in the tests, so the client's five-second memory of an exchange never hides a change.
  const simpleswap = new SimpleSwap({ apiUrl: 'https://api.simpleswap.io', apiKey: KEY, fiatApiKey: FIAT_KEY, fetch: fakeFetch, now: () => (clock += 10_000) });
  await treasuryRoutes(app, {
    desk: config ? deskSettings(config, true).desk : null,
    simpleswap,
    validate: async (address) => address.startsWith('gb1') && address.length > 20,
    tip: async () => tip,
    forwardClientIp: false,
  });
  await app.ready();
  return app;
}

const call = (app: FastifyInstance) => ({
  get: async (url: string, token?: string) => {
    const r = await app.inject({ method: 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: r.statusCode, body: r.json() };
  },
  post: async (url: string, payload: unknown, token?: string) => {
    const r = await app.inject({ method: 'POST', url, payload: payload as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: r.statusCode, body: r.json() };
  },
});

describe.skipIf(!dbUrl)('treasury desk (PostgreSQL)', () => {
  let app: FastifyInstance;
  let api: ReturnType<typeof call>;
  let db: typeof import('../src/db/index.js');
  let block = 0;

  /** Puts a payment into the explorer's tables, as the indexer would after a block. */
  async function pays(txid: string, address: string, value: number, height: number) {
    await db.query('INSERT INTO address_txs (address, block_height, block_index, txid, received, sent) VALUES ($1, $2, $3, $4, $5, 0)', [address, height, ++block, txid, value]);
    await db.query(`INSERT INTO outputs (txid, vout, block_height, value, script_type, address, script_hex) VALUES ($1, 0, $2, $3, 'witness_v0_keyhash', $4, '0014')`, [txid, height, value, address]);
  }
  const tx = (n: number) => n.toString(16).padStart(64, '0');

  beforeAll(async () => {
    const setup = new (await import('pg')).default.Client({ connectionString: dbUrl });
    await setup.connect();
    await setup.query('DROP SCHEMA IF EXISTS treasury_test CASCADE');
    await setup.query('CREATE SCHEMA treasury_test');
    await setup.end();
    db = await import('../src/db/index.js');
    await db.migrate();
    app = await build(CONFIG);
    api = call(app);
  });
  afterAll(async () => {
    await app?.close();
    await db?.pool.end();
  });

  it('answers "not switched on" everywhere while the desk is off', async () => {
    const off = await build(null);
    const o = call(off);
    expect((await o.get('/api/v1/treasury/quote?from=usd:usd&amount=100')).status).toBe(501);
    expect((await o.post('/api/v1/treasury/orders', { from: 'usd:usd', amount: '100', address: BUYER })).status).toBe(501);
    expect((await o.get('/api/v1/treasury/desk/orders', TOKEN)).status).toBe(501);
    await off.close();
  });

  it('takes no new orders while it is closed, and no cards when the operator left them out', async () => {
    const closed = await build({ ...CONFIG, open: false });
    const c = call(closed);
    const q = await c.get('/api/v1/treasury/quote?from=usd:usd&amount=100');
    expect(q.status).toBe(503);
    expect(q.body.error).toMatch(/takes no new orders/);
    expect((await c.post('/api/v1/treasury/orders', { from: 'usd:usd', amount: '100', address: BUYER })).status).toBe(503);
    // The operator still gets in, and orders already made can still be looked at.
    expect((await c.get('/api/v1/treasury/desk/orders', TOKEN)).status).toBe(200);
    expect((await c.get('/api/v1/treasury/orders/AAAAAAAAAAAAAAAA')).status).toBe(404);
    await closed.close();

    const coins = await build({ ...CONFIG, card: false });
    const k = call(coins);
    const card = await k.post('/api/v1/treasury/orders', { from: 'usd:usd', amount: '100', address: BUYER });
    expect(card.status).toBe(400);
    expect(card.body.error).toMatch(/does not take card or bank payments/);
    expect((await k.get('/api/v1/treasury/quote?from=btc:btc&amount=0.001')).body.problem).toBeNull();
    await coins.close();
    expect(exchanges.size).toBe(0);
  });

  it('quotes what a card payment would buy, and says why an amount would not work', async () => {
    const q = await api.get('/api/v1/treasury/quote?from=usd:usd&amount=100');
    expect(q.status).toBe(200);
    // 100 dollars is 1.25 LTC; at 2500 BSTY each that is 3125 BSTY.
    expect(q.body).toMatchObject({ from: 'usd:usd', intake: { currency: 'ltc:ltc', amount: '1.25' }, rate: '2500', bsty: 312_500_000_000, min: '30', problem: null });
    // A card is a fiat currency: the fiat key asks, the other key is not used for it.
    expect(seen.filter((r) => r.url.pathname === '/v3/estimates').at(-1)!.key).toBe(FIAT_KEY);
    expect((await api.get('/api/v1/treasury/quote?from=usd:usd&amount=2')).body.problem).toMatch(/below the smallest order/);
    expect((await api.get('/api/v1/treasury/quote?from=usd:usd&amount=1000')).body.problem).toMatch(/above the largest order/);
    const own = await api.get('/api/v1/treasury/quote?from=ltc:ltc&amount=1');
    expect(own.status).toBe(400);
    expect(own.body.error).toMatch(/swap board/);
  });

  let card = '';
  it('opens an order for a card payment: the payment goes to the desk, the BSTY to the buyer', async () => {
    const bad = await api.post('/api/v1/treasury/orders', { from: 'usd:usd', amount: '100', address: 'not an address' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/not a GlobalBoost address/);
    expect((await api.post('/api/v1/treasury/orders', { from: 'usd:usd', amount: '2', address: BUYER })).body.error).toMatch(/below the smallest order/);
    // Nothing was started at SimpleSwap for an order that was refused.
    expect(exchanges.size).toBe(0);

    const r = await api.post('/api/v1/treasury/orders', { from: 'usd:usd', amount: '100', address: BUYER });
    expect(r.status).toBe(201);
    card = r.body.id;
    expect(card).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(r.body).toMatchObject({ status: 'waiting', address: BUYER, rate: '2500', owed: null, estimate: 312_500_000_000, payout: null, pay: { from: 'usd:usd', amount: '100', redirectUrl: 'https://pay.example.com/o/ex1abc', depositAddress: null }, intake: { currency: 'ltc:ltc', expected: '1.25', received: null }, desk: { name: 'GlobalBoost', hours: 12, contact: 'desk@example.com' } });
    // The buyer cannot choose where the payment goes: the desk's own address, set on the server.
    const post = seen.find((s) => s.method === 'POST')!;
    expect(post.key).toBe(FIAT_KEY);
    expect(post.body).toMatchObject({ tickerFrom: 'usd', tickerTo: 'ltc', networkTo: 'ltc', addressTo: DESK_ADDRESS, amount: '100' });
    // Nothing a browser gets holds a key or the desk token.
    expect(JSON.stringify(r.body)).not.toMatch(new RegExp(`${KEY}|${FIAT_KEY}|${TOKEN}`));
  });

  it('follows the payment and works out what is owed from what arrived', async () => {
    expect((await api.get('/api/v1/treasury/orders/nope')).status).toBe(400);
    expect((await api.get('/api/v1/treasury/orders/AAAAAAAAAAAAAAAA')).status).toBe(404);
    const x = exchanges.get('ex1abc')!;
    x.status = 'exchanging';
    expect((await api.get(`/api/v1/treasury/orders/${card}`)).body).toMatchObject({ status: 'paying', pay: { exchangeStatus: 'exchanging' }, owed: null });
    // SimpleSwap is away for a moment: the order stands as it was.
    away = true;
    expect((await api.get(`/api/v1/treasury/orders/${card}`)).body.status).toBe('paying');
    away = false;
    // A little less arrived than expected. What is owed follows what arrived: 1.2 LTC, 3000 BSTY.
    x.status = 'finished';
    x.amountTo = '1.2';
    tip = 1010;
    const due = (await api.get(`/api/v1/treasury/orders/${card}`)).body;
    expect(due).toMatchObject({ status: 'due', owed: 300_000_000_000, estimate: null, intake: { expected: '1.25', received: '1.2' }, pay: { redirectUrl: null } });
    // It was read with the key that made it, first time: the fiat key.
    expect(seen.filter((s) => s.url.pathname === '/v3/exchanges/ex1abc').every((s) => s.key === FIAT_KEY)).toBe(true);
  });

  it('marks the order as sent when exactly what is owed reaches the address, and not before', async () => {
    const order = () => api.get(`/api/v1/treasury/orders/${card}`).then((r) => r.body);
    // Another amount to the same address: somebody else's business.
    await pays(tx(1), BUYER, 5_000_000_000, 1011);
    expect((await order()).status).toBe('due');
    // The right amount, but from before the order fell due.
    await pays(tx(2), BUYER, 300_000_000_000, 1005);
    expect((await order()).status).toBe('due');
    // The right amount to another address.
    await pays(tx(3), 'gb1qsomebodyelsexxxxxxxxxxxxxxxxxxxxxxxxxxx', 300_000_000_000, 1012);
    expect((await order()).status).toBe('due');
    await pays(tx(4), BUYER, 300_000_000_000, 1012);
    const sent = await order();
    expect(sent).toMatchObject({ status: 'sent', payout: { txid: tx(4), vout: 0 }, owed: 300_000_000_000 });
    // And it stays that way without asking SimpleSwap again.
    const before = seen.length;
    expect((await order()).status).toBe('sent');
    expect(seen.length).toBe(before);
  });

  it('takes coins too, with the other key, and one payment settles one order', async () => {
    const make = async () => (await api.post('/api/v1/treasury/orders', { from: 'btc:btc', amount: '0.001', address: BUYER, refundAddress: 'bc1qrefundxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' })).body;
    const a = await make();
    const b = await make();
    expect(a).toMatchObject({ status: 'waiting', estimate: 200_000_000_000, pay: { from: 'btc:btc', depositAddress: 'bc1qdepositaddressxxxxxxxxxxxxxxxxxxxxxxxxxx', redirectUrl: null } });
    const posts = seen.filter((s) => s.method === 'POST').slice(-2);
    expect(posts.every((p) => p.key === KEY && p.body.addressTo === DESK_ADDRESS && p.body.userRefundAddress === 'bc1qrefundxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx')).toBe(true);
    for (const id of [a.pay.exchangeId, b.pay.exchangeId]) Object.assign(exchanges.get(id)!, { status: 'finished', amountTo: '0.8' });
    tip = 1020;
    const get = (id: string) => api.get(`/api/v1/treasury/orders/${id}`).then((r) => r.body);
    expect((await get(a.id)).status).toBe('due');
    expect((await get(b.id)).status).toBe('due');
    // One payment of 2000 BSTY: it settles one of the two orders, and the other stays due.
    await pays(tx(5), BUYER, 200_000_000_000, 1021);
    const after = [await get(a.id), await get(b.id)].map((o) => o.status).sort();
    expect(after).toEqual(['due', 'sent']);
  });

  it('shows the operator what is due, behind the desk token only', async () => {
    expect((await api.get('/api/v1/treasury/desk/orders')).status).toBe(401);
    expect((await api.get('/api/v1/treasury/desk/orders', 'wrong-token-wrong-token-wrong')).status).toBe(401);
    const list = await api.get('/api/v1/treasury/desk/orders', TOKEN);
    expect(list.status).toBe(200);
    expect(list.body.desk).toMatchObject({ name: 'GlobalBoost', intake: 'ltc:ltc', address: DESK_ADDRESS, rate: '2500' });
    expect(list.body.due).toEqual({ orders: 1, boosts: 200_000_000_000 });
    // What is due comes first.
    expect(list.body.orders.map((o: any) => o.status)).toEqual(['due', 'sent', 'sent']);
    expect(JSON.stringify(list.body)).not.toContain(TOKEN);
  });

  it('lets the operator name the payment when it was made in another amount, or cancel with a word why', async () => {
    const list = (await api.get('/api/v1/treasury/desk/orders', TOKEN)).body;
    const due = list.orders.find((o: any) => o.status === 'due');
    expect((await api.post(`/api/v1/treasury/desk/orders/${due.id}/sent`, { txid: tx(6) })).status).toBe(401);
    expect((await api.post(`/api/v1/treasury/desk/orders/${due.id}/sent`, { txid: 'abc' }, TOKEN)).status).toBe(400);
    // Not in a block, or not to this address.
    expect((await api.post(`/api/v1/treasury/desk/orders/${due.id}/sent`, { txid: tx(6) }, TOKEN)).body.error).toMatch(/not in a block yet/);
    // A payment that already settled another order cannot settle this one.
    expect((await api.post(`/api/v1/treasury/desk/orders/${due.id}/sent`, { txid: tx(5) }, TOKEN)).status).toBe(400);
    // The operator paid a rounder sum. It does not match by itself; named, it does.
    await pays(tx(6), BUYER, 200_100_000_000, 1022);
    expect((await api.get(`/api/v1/treasury/orders/${due.id}`)).body.status).toBe('due');
    const marked = await api.post(`/api/v1/treasury/desk/orders/${due.id}/sent`, { txid: tx(6).toUpperCase() }, TOKEN);
    expect(marked.body).toMatchObject({ status: 'sent', payout: { txid: tx(6) } });
    expect((await api.post(`/api/v1/treasury/desk/orders/${due.id}/sent`, { txid: tx(6) }, TOKEN)).body.error).toMatch(/already marked/);

    // An order nobody will pay for is cancelled with a note; a sent one cannot be.
    const fresh = (await api.post('/api/v1/treasury/orders', { from: 'usd:usd', amount: '50', address: BUYER })).body;
    expect((await api.post(`/api/v1/treasury/desk/orders/${fresh.id}/cancel`, { note: 'x'.repeat(400) }, TOKEN)).status).toBe(400);
    const cancelled = await api.post(`/api/v1/treasury/desk/orders/${fresh.id}/cancel`, { note: 'Out of stock today' }, TOKEN);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', note: 'Out of stock today' });
    expect((await api.get(`/api/v1/treasury/orders/${fresh.id}`)).body).toMatchObject({ status: 'cancelled', note: 'Out of stock today' });
    expect((await api.post(`/api/v1/treasury/desk/orders/${due.id}/cancel`, {}, TOKEN)).status).toBe(400);
  });
});
