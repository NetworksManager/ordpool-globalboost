/**
 * SimpleSwap and Biconomy clients against stand-in servers. No request leaves
 * the machine. What matters most: the operator's key goes out in the header
 * and never comes back in anything a browser gets.
 */
import { describe, it, expect } from 'vitest';
import { FINAL_STATUSES, ProviderError, SimpleSwap, normalizeCurrency, normalizeExchange, normalizePairs, parseAddressText, parseAmount, parseCurrencyId } from '../src/lib/simpleswap.js';
import { Biconomy, normalizeLevels, quoteBuy, quoteSell } from '../src/lib/biconomy.js';

const KEY = 'a485207e-b456-4621-b01b-81eb2554904f';
const FIAT_KEY = '470560ec-2a89-47f3-bb7d-156d79f0e824';

interface Seen { method: string; url: URL; headers: Record<string, string>; body: any }
type Handler = (req: Seen) => { status?: number; json?: unknown; text?: string } | Promise<never>;

/** A fetch that answers from `handler` and remembers what it was asked. */
function server(handler: Handler) {
  const seen: Seen[] = [];
  const fetch = (async (input: URL | string, init: RequestInit = {}) => {
    const req: Seen = { method: init.method ?? 'GET', url: new URL(String(input)), headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
    seen.push(req);
    const r = await handler(req);
    return new Response(r.text ?? JSON.stringify(r.json ?? null), { status: r.status ?? 200 });
  }) as typeof fetch;
  return { fetch, seen };
}

const CURRENCIES = [
  { name: 'Bitcoin', ticker: 'btc', network: 'btc', hasExtraId: false, extraId: '', isFiat: false, precision: 8, validationAddress: '^(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}$', warningsFrom: [], warningsTo: [] },
  { name: 'Tether', ticker: 'usdt', network: 'eth', hasExtraId: false, isFiat: false, precision: 6 },
  { name: 'XRP', ticker: 'xrp', network: 'xrp', hasExtraId: true, extraId: 'Destination tag', isFiat: false, validationExtra: '^\\d{1,10}$', warningsTo: ['Use a tag if your exchange needs one.'] },
  { name: 'broken' },
];
// Field for field what SimpleSwap's API reference shows for an exchange (api.simpleswap.io/docs):
// expectedAmount is what was asked for, amountFrom what has arrived (nothing yet, while waiting).
const EXCHANGE = {
  id: 'abc123def', type: 'floating', status: 'waiting', createdAt: '2027-01-01T10:00:00.000Z', validUntil: null,
  tickerFrom: 'btc', networkFrom: 'btc', tickerTo: 'usdt', networkTo: 'eth',
  expectedAmount: '0.01', amountFrom: '0', amountTo: '612.5', addressFrom: 'bc1qdepositaddressxxxxxxxxxxxxxxxxxxxxxxxxxx', addressTo: '0x52908400098527886E0F7030069857D2E4169EE7',
  extraIdFrom: '', extraIdTo: '', userRefundAddress: 'bc1qrefundxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', txFrom: null, txTo: null, updatedAt: '2027-01-01T10:00:00.000Z', redirectUrl: null,
};

function simpleswap(handler: Handler, extra: Partial<ConstructorParameters<typeof SimpleSwap>[0]> = {}) {
  const s = server(handler);
  let now = 1_000_000;
  const client = new SimpleSwap({ apiUrl: 'https://api.simpleswap.io/', apiKey: KEY, fetch: s.fetch, now: () => now, ...extra });
  return { client, seen: s.seen, tick: (ms: number) => { now += ms; } };
}
const fails = async (p: Promise<unknown>): Promise<ProviderError> => {
  const err = await p.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(ProviderError);
  return err as ProviderError;
};

describe('SimpleSwap: what people type', () => {
  it('reads currency ids, amounts and addresses, and refuses anything odd', () => {
    expect(parseCurrencyId(' BTC:btc ')).toEqual({ ticker: 'btc', network: 'btc' });
    expect(parseCurrencyId('usdt:eth')).toEqual({ ticker: 'usdt', network: 'eth' });
    for (const bad of ['btc', 'btc:', ':btc', 'a:b:c', 'btc:b tc', 'btc/../x:btc', undefined, 7]) expect(() => parseCurrencyId(bad)).toThrow(ProviderError);
    expect(parseAmount('0.5')).toBe('0.5');
    expect(parseAmount(' 1,000.25 ')).toBe('1000.25');
    expect(parseAmount(2)).toBe('2');
    for (const bad of ['0', '-1', '1e5', 'abc', '', '.5', undefined]) expect(() => parseAmount(bad)).toThrow(ProviderError);
    expect(parseAddressText(' bc1qxyz ', 'the address', true)).toBe('bc1qxyz');
    expect(parseAddressText('', 'the memo', false)).toBe('');
    expect(() => parseAddressText('', 'the address', true)).toThrow(/Enter the address/);
    for (const bad of ['two words', 'x'.repeat(201), '<script>', 'a"b', 'line\nbreak']) expect(() => parseAddressText(bad, 'the address', true)).toThrow(ProviderError);
  });
});

describe('SimpleSwap: reading its answers', () => {
  it('keeps what a page needs of a currency and drops broken rows', () => {
    expect(normalizeCurrency(CURRENCIES[0])).toMatchObject({ ticker: 'btc', network: 'btc', name: 'Bitcoin', isFiat: false, hasExtraId: false, extraIdName: null, precision: 8 });
    expect(normalizeCurrency(CURRENCIES[2])).toMatchObject({ hasExtraId: true, extraIdName: 'Destination tag', extraIdRegex: '^\\d{1,10}$', warningsTo: ['Use a tag if your exchange needs one.'] });
    expect(normalizeCurrency(CURRENCIES[3])).toBeNull();
    expect(normalizeCurrency({ ticker: 'BTC', network: '../etc' })).toBeNull();
    // hasExtraId decides, even when a label comes along; a label alone counts when the flag is missing.
    expect(normalizeCurrency({ ticker: 'eth', network: 'eth', hasExtraId: false, extraId: 'Memo' })).toMatchObject({ hasExtraId: false, extraIdName: null });
    expect(normalizeCurrency({ ticker: 'xlm', network: 'xlm', extraId: 'Memo' })).toMatchObject({ hasExtraId: true, extraIdName: 'Memo' });
    // A currency SimpleSwap has switched off is not offered.
    expect(normalizeCurrency({ ...CURRENCIES[0], enabled: false })).toBeNull();
    expect(normalizeCurrency({ ...CURRENCIES[0], enabled: true })).not.toBeNull();
  });

  it('reads pairs as a map or as a list', () => {
    const of = { ticker: 'btc', network: 'btc' };
    expect(normalizePairs({ 'btc:btc': ['eth:eth', 'usdt:eth', 42, 'bad id'] }, of)).toEqual(['eth:eth', 'usdt:eth']);
    expect(normalizePairs(['ltc:ltc'], of)).toEqual(['ltc:ltc']);
    expect(normalizePairs(null, of)).toEqual([]);
  });

  it('reads an exchange whichever way its fields are spelled', () => {
    const e = normalizeExchange(EXCHANGE);
    expect(e).toMatchObject({ id: 'abc123def', status: 'waiting', from: { ticker: 'btc', amount: '0.01', depositAddress: EXCHANGE.addressFrom }, to: { ticker: 'usdt', network: 'eth', address: EXCHANGE.addressTo }, refundAddress: EXCHANGE.userRefundAddress, redirectUrl: null });
    const snake = normalizeExchange({ public_id: 'zz99', status: 'Finished', ticker_from: 'usd', ticker_to: 'btc', address_from: null, amount_to: 0.001, redirect_url: 'https://pay.example.com/o/1', tx_to: 'ab'.repeat(32) });
    expect(snake).toMatchObject({ id: 'zz99', status: 'finished', to: { amount: '0.001', tx: 'ab'.repeat(32) }, redirectUrl: 'https://pay.example.com/o/1' });
    expect(FINAL_STATUSES).toContain(snake.status);
    // The amount to send is the one asked for, not the (still empty) amount that has arrived.
    expect(normalizeExchange({ ...EXCHANGE, amountFrom: '', amountTo: '' })).toMatchObject({ from: { amount: '0.01' }, to: { amount: null } });
    expect(normalizeExchange({ id: 'x1y2', amountFrom: '0.02' }).from.amount).toBe('0.02');
    expect(normalizeExchange({ id: 'x1y2', amountFrom: '0', amountTo: null }).from.amount).toBeNull();
    // Only https links reach a page.
    expect(normalizeExchange({ id: 'x1y2', redirectUrl: 'javascript:alert(1)' }).redirectUrl).toBeNull();
    expect(normalizeExchange({ id: 'x1y2', redirectUrl: 'http://pay.example.com' }).redirectUrl).toBeNull();
    expect(() => normalizeExchange({ status: 'waiting' })).toThrow(/without an exchange id/);
  });
});

describe('SimpleSwap: the client', () => {
  it('sends the key in the header, to the documented paths', async () => {
    const { client, seen } = simpleswap((r) => (r.url.pathname === '/v3/currencies' ? { json: { result: CURRENCIES, traceId: 't1' } } : { json: { result: { 'btc:btc': ['usdt:eth'] } } }));
    const list = await client.currencies();
    expect(list.map((c) => `${c.ticker}:${c.network}`)).toEqual(['btc:btc', 'usdt:eth', 'xrp:xrp']);
    expect(await client.pairs({ ticker: 'btc', network: 'btc' }, false)).toEqual(['usdt:eth']);
    expect(seen[0]).toMatchObject({ method: 'GET', headers: { 'x-api-key': KEY, accept: 'application/json' } });
    expect(seen[0].url.href).toBe('https://api.simpleswap.io/v3/currencies');
    expect(seen[1].url.href).toBe('https://api.simpleswap.io/v3/pairs/btc/btc?fixed=false');
    // The key travels in the header only.
    expect(seen.every((r) => !r.url.href.includes(KEY))).toBe(true);
  });

  it('asks for the list once in ten minutes, and again after a failure', async () => {
    let fail = true;
    const { client, seen, tick } = simpleswap(() => (fail ? { status: 500, json: { message: 'down' } } : { json: { result: CURRENCIES } }));
    expect((await fails(client.currencies())).status).toBe(502);
    fail = false;
    expect(await client.currencies()).toHaveLength(3);
    await client.currencies();
    expect(seen).toHaveLength(2);
    tick(11 * 60_000);
    await client.currencies();
    expect(seen).toHaveLength(3);
  });

  it('estimates with the range, and says what the range is when the amount is outside it', async () => {
    const { client, seen } = simpleswap((r) => {
      if (r.url.pathname === '/v3/ranges') return { json: { result: { min: '0.0005', max: null } } };
      if (r.url.searchParams.get('amount') === '0.0001') return { status: 422, json: { message: 'Amount is out of range', traceId: 'x' } };
      return { json: { result: { estimatedAmount: '612.5', rateId: null, validUntil: null } } };
    });
    const q = { from: { ticker: 'btc', network: 'btc' }, to: { ticker: 'usdt', network: 'eth' }, fixed: false };
    expect(await client.estimate({ ...q, amount: '0.01' })).toEqual({ estimatedAmount: '612.5', rateId: null, validUntil: null, min: '0.0005', max: null, note: null });
    expect(Object.fromEntries(seen[1].url.searchParams)).toEqual({ fixed: 'false', tickerFrom: 'btc', tickerTo: 'usdt', networkFrom: 'btc', networkTo: 'eth', reverse: 'false', amount: '0.01' });
    expect(await client.estimate({ ...q, amount: '0.0001' })).toMatchObject({ estimatedAmount: null, min: '0.0005', note: 'Amount is out of range' });
    // The range was asked for once.
    expect(seen.filter((r) => r.url.pathname === '/v3/ranges')).toHaveLength(1);
  });

  it('creates an exchange with the documented body and hands back the deposit address', async () => {
    const { client, seen } = simpleswap((r) => (r.method === 'POST' ? { json: { result: EXCHANGE } } : { json: { result: CURRENCIES } }));
    const e = await client.create({ from: { ticker: 'btc', network: 'btc' }, to: { ticker: 'usdt', network: 'eth' }, amount: '0.01', fixed: false, addressTo: EXCHANGE.addressTo, refundAddress: EXCHANGE.userRefundAddress }, '203.0.113.9');
    expect(e.from.depositAddress).toBe(EXCHANGE.addressFrom);
    const post = seen.find((r) => r.method === 'POST')!;
    expect(post.url.pathname).toBe('/v3/exchanges');
    // Only what there is to say: no empty extra id, no rate id, and no fee of our own (the partner dashboard sets it).
    expect(post.body).toEqual({ fixed: false, tickerFrom: 'btc', tickerTo: 'usdt', amount: '0.01', networkFrom: 'btc', networkTo: 'eth', reverse: false, addressTo: EXCHANGE.addressTo, userRefundAddress: EXCHANGE.userRefundAddress });
    expect(Object.keys(post.body as object)).not.toEqual(expect.arrayContaining(['extraIdTo', 'rateId', 'customFee', 'userRefundExtraId']));
    expect(e.from.amount).toBe('0.01');
    expect(post.headers).toMatchObject({ 'x-api-key': KEY, 'content-type': 'application/json', 'x-client-ip': '203.0.113.9' });
    // Without an address to pass on, none is sent.
    await client.create({ from: { ticker: 'btc', network: 'btc' }, to: { ticker: 'usdt', network: 'eth' }, amount: '0.01', fixed: false, addressTo: EXCHANGE.addressTo });
    expect(seen.at(-1)!.headers).not.toHaveProperty('x-client-ip');
    // An answer with no amounts at all still tells the person how much to send: what they asked for.
    const bare = simpleswap((r) => (r.method === 'POST' ? { json: { result: { id: 'bare1', status: 'waiting', addressFrom: EXCHANGE.addressFrom } } } : { json: { result: CURRENCIES } }));
    expect((await bare.client.create({ from: { ticker: 'btc', network: 'btc' }, to: { ticker: 'usdt', network: 'eth' }, amount: '0.03', fixed: false, addressTo: EXCHANGE.addressTo })).from.amount).toBe('0.03');
  });

  it('uses the fiat key for card and bank currencies, and the other one for everything else', async () => {
    const usd = { name: 'US Dollar', ticker: 'usd', network: 'usd', isFiat: true };
    const { client, seen } = simpleswap((r) => {
      if (r.url.pathname === '/v3/currencies') return { json: { result: r.headers['x-api-key'] === FIAT_KEY ? [usd, ...CURRENCIES] : CURRENCIES } };
      if (r.method === 'POST') return { json: { result: { ...EXCHANGE, tickerFrom: r.body.tickerFrom, redirect_url: 'https://pay.example.com/o/1' } } };
      if (r.url.pathname.startsWith('/v3/exchanges/')) return r.headers['x-api-key'] === FIAT_KEY ? { json: { result: EXCHANGE } } : { status: 404, json: { message: 'Exchange not found' } };
      return { json: { result: null } };
    }, { fiatApiKey: FIAT_KEY });
    expect(client.fiatEnabled).toBe(true);
    expect((await client.currencies()).map((c) => c.ticker)).toEqual(['btc', 'usdt', 'xrp', 'usd']);
    const card = await client.create({ from: { ticker: 'usd', network: 'usd' }, to: { ticker: 'btc', network: 'btc' }, amount: '100', fixed: false, addressTo: 'bc1qxyz' });
    expect(card.redirectUrl).toBe('https://pay.example.com/o/1');
    expect(seen.at(-1)!.headers['x-api-key']).toBe(FIAT_KEY);
    await client.create({ from: { ticker: 'btc', network: 'btc' }, to: { ticker: 'usdt', network: 'eth' }, amount: '0.01', fixed: false, addressTo: EXCHANGE.addressTo });
    expect(seen.at(-1)!.headers['x-api-key']).toBe(KEY);
    // An exchange id does not say which key made it: the second key is tried.
    expect((await client.exchange('abc123def')).id).toBe('abc123def');
    expect(seen.slice(-2).map((r) => r.headers['x-api-key'])).toEqual([KEY, FIAT_KEY]);
  });

  it('reads an exchange with the key that made it, and asks each kind of pair with its own key', async () => {
    const usd = { name: 'US Dollar', ticker: 'usd', network: 'usd', isFiat: true };
    const made = new Map<string, string>();
    const { client, seen } = simpleswap((r) => {
      const key = r.headers['x-api-key'];
      if (r.url.pathname === '/v3/currencies') return { json: { result: key === FIAT_KEY ? [usd, ...CURRENCIES] : CURRENCIES } };
      if (r.url.pathname === '/v3/ranges') return { json: { result: { min: '1', max: null } } };
      if (r.url.pathname === '/v3/estimates') return { json: { result: { estimatedAmount: '2' } } };
      if (r.url.pathname.startsWith('/v3/pairs/')) return { json: { result: { [`${r.url.pathname.split('/')[3]}:${r.url.pathname.split('/')[4]}`]: ['btc:btc'] } } };
      if (r.method === 'POST') {
        const id = `made${made.size + 1}`;
        made.set(id, key);
        return { json: { result: { ...EXCHANGE, id } } };
      }
      const id = r.url.pathname.split('/').pop()!;
      // SimpleSwap does not say "wrong key" the same way everywhere: not found, forbidden or bad request.
      if (made.get(id) !== key) return id === 'made1' ? { status: 403, json: { message: 'Forbidden' } } : { status: 404, json: { message: 'Exchange not found' } };
      return { json: { result: { ...EXCHANGE, id } } };
    }, { fiatApiKey: FIAT_KEY });
    const card = { from: { ticker: 'usd', network: 'usd' }, to: { ticker: 'btc', network: 'btc' }, amount: '100', fixed: false };
    const coin = { from: { ticker: 'btc', network: 'btc' }, to: { ticker: 'usdt', network: 'eth' }, amount: '0.01', fixed: false };
    const keysFor = (path: string) => seen.filter((r) => r.url.pathname.startsWith(path)).map((r) => r.headers['x-api-key']);

    // Everything about a pair with a card or bank currency in it goes out with the fiat (or all types) key.
    await client.estimate(card);
    await client.pairs(card.from, false);
    expect([...new Set([...keysFor('/v3/ranges'), ...keysFor('/v3/estimates'), ...keysFor('/v3/pairs/')])]).toEqual([FIAT_KEY]);
    // And coin to coin never touches it.
    seen.length = 0;
    await client.estimate(coin);
    await client.pairs(coin.from, false);
    expect([...new Set(seen.map((r) => r.headers['x-api-key']))]).toEqual([KEY]);

    const a = await client.create({ ...card, addressTo: 'bc1qxyz' });
    const b = await client.create({ ...coin, addressTo: EXCHANGE.addressTo });
    expect([made.get(a.id), made.get(b.id)]).toEqual([FIAT_KEY, KEY]);
    // Each is read with the key that made it, first time, with no wrong try before it.
    seen.length = 0;
    expect((await client.exchange(a.id)).id).toBe(a.id);
    expect((await client.exchange(b.id)).id).toBe(b.id);
    expect(seen.map((r) => r.headers['x-api-key'])).toEqual([FIAT_KEY, KEY]);

    // After a restart nothing is remembered: the plain key is tried, then the other, whatever the refusal looks like.
    const again = simpleswap((r) => {
      const key = r.headers['x-api-key'];
      if (r.url.pathname === '/v3/currencies') return { json: { result: CURRENCIES } };
      const id = r.url.pathname.split('/').pop()!;
      if (made.get(id) !== key) return { status: id === 'made1' ? 403 : 404, json: { message: 'no' } };
      return { json: { result: { ...EXCHANGE, id } } };
    }, { fiatApiKey: FIAT_KEY });
    expect((await again.client.exchange(a.id)).id).toBe(a.id);
    expect(again.seen.map((r) => r.headers['x-api-key'])).toEqual([KEY, FIAT_KEY]);
    // Once found, it is remembered.
    again.tick(6_000);
    again.seen.length = 0;
    await again.client.exchange(a.id);
    expect(again.seen.map((r) => r.headers['x-api-key'])).toEqual([FIAT_KEY]);
    // An id nobody made fails once per key and then says so.
    const err = await fails(again.client.exchange('nobody9'));
    expect(err.status).toBe(404);
  });

  it('says plainly when it is not set up', async () => {
    const off = new SimpleSwap({ apiUrl: 'https://api.simpleswap.io', apiKey: '', fetch: (() => { throw new Error('no request expected'); }) as never });
    expect(off.enabled).toBe(false);
    const err = await fails(off.currencies());
    expect(err).toMatchObject({ status: 501, message: 'Swaps through SimpleSwap are not set up on this explorer.' });
  });

  it('turns every kind of failure into words, without the key in them', async () => {
    const cases: [number, unknown, number, RegExp][] = [
      [400, { message: `Invalid x-api-key ${KEY} for pair` }, 400, /Invalid x-api-key \[key\] for pair/],
      [401, { message: 'Wrong API key' }, 502, /did not accept this explorer's API key/],
      [403, { message: 'Forbidden' }, 502, /API key/],
      [404, { message: 'Pair not found' }, 404, /Pair not found/],
      [422, { message: 'Amount is out of range' }, 422, /out of range/],
      [429, {}, 503, /limiting requests/],
      [503, { message: 'upstream exploded at host 10.0.0.7' }, 502, /has a problem right now/],
      [200, { error: true, message: 'Pair is disabled' }, 400, /Pair is disabled/],
    ];
    for (const [status, json, expected, words] of cases) {
      const { client } = simpleswap(() => ({ status, json }));
      const err = await fails(client.exchange('abc123def'));
      expect(err.status).toBe(expected);
      expect(err.message).toMatch(words);
      expect(err.message).not.toContain(KEY);
    }
    // The network fails: the URL in the error is not passed on.
    const { client } = simpleswap(() => Promise.reject(new Error(`connect ECONNREFUSED https://api.simpleswap.io/v3?key=${KEY}`)));
    expect(await fails(client.exchange('abc123def'))).toMatchObject({ status: 502, message: 'SimpleSwap could not be reached. Try again in a moment.' });
    const html = simpleswap(() => ({ text: '<html>gateway</html>' }));
    expect((await fails(html.client.exchange('abc123def'))).message).toMatch(/cannot read/);
  });
});

describe('Biconomy: the BSTY market', () => {
  const TICKERS = { code: 0, message: 'Success', data: [{ symbol: 'BTC_USDT', last: '61000' }, { symbol: 'BSTY_USDT', last: '0.0185', high: '0.02', low: '0.017', vol: '4100.5', deal: '75.2', change: '-0.031', buy: '0.018', sell: '0.019' }] };
  const DEPTH = { code: 0, data: { asks: [['0.021', '2000'], ['0.019', '500'], ['0.020', '1000']], bids: [['0.017', '900'], ['0.018', '300'], ['junk', '1']] } };
  const market = (handler: Handler) => {
    const s = server(handler);
    let now = 5_000_000;
    return { client: new Biconomy({ apiUrl: 'https://api.biconomy.com', symbol: 'BSTY_USDT', fetch: s.fetch, now: () => now }), seen: s.seen, tick: (ms: number) => { now += ms; } };
  };

  it('reads price, volume and the order book, without a key', async () => {
    const { client, seen, tick } = market((r) => ({ json: r.url.pathname.endsWith('/tickers') ? TICKERS : DEPTH }));
    const m = await client.market();
    expect(m).toMatchObject({ available: true, symbol: 'BSTY_USDT', base: 'BSTY', quote: 'USDT', last: 0.0185, bid: 0.018, ask: 0.019, volumeBase: 4100.5, volumeQuote: 75.2, change: -0.031, note: null });
    expect(m.asks).toEqual([[0.019, 500], [0.02, 1000], [0.021, 2000]]);
    expect(m.bids).toEqual([[0.018, 300], [0.017, 900]]);
    expect(seen.map((r) => r.url.pathname + r.url.search)).toEqual(['/api/v3/tickers', '/api/v3/depth?symbol=BSTY_USDT&limit=100']);
    expect(seen.every((r) => !('x-api-key' in r.headers) && !('X-API-KEY' in r.headers))).toBe(true);
    await client.market();
    expect(seen).toHaveLength(2);
    tick(31_000);
    await client.market();
    expect(seen).toHaveLength(4);
  });

  it('says so when the pair is not listed or the exchange is down, instead of failing', async () => {
    const unlisted = await market(() => ({ json: { code: 0, data: [{ symbol: 'BTC_USDT', last: '1' }] } })).client.market();
    expect(unlisted).toMatchObject({ available: false, last: null, note: 'The exchange does not list BSTY/USDT right now.' });
    const down = market(() => ({ status: 502, text: 'bad gateway' }));
    expect(await down.client.market()).toMatchObject({ available: false, note: 'The exchange could not be read just now.' });
    // A failure is only remembered for ten seconds.
    down.tick(11_000);
    await down.client.market();
    expect(down.seen).toHaveLength(2);
    const noBook = await market((r) => (r.url.pathname.endsWith('/tickers') ? { json: TICKERS } : { status: 500, text: '' })).client.market();
    expect(noBook).toMatchObject({ available: true, last: 0.0185, asks: [], bids: [] });
  });

  it('prices an order against the book, and shows when the book is too thin', () => {
    const asks = normalizeLevels(DEPTH.data.asks, true);
    // 9.5 USDT buys all 500 at 0.019; the next 10 USDT buy 500 more at 0.020.
    const small = quoteBuy(asks, 9.5);
    expect(small).toMatchObject({ filled: true, worst: 0.019 });
    expect(small.base).toBeCloseTo(500, 6);
    const two = quoteBuy(asks, 19.5);
    expect(two.base).toBeCloseTo(1000, 6);
    expect(two.average).toBeCloseTo(0.0195, 6);
    expect(two.worst).toBe(0.02);
    // The whole book is worth 9.5 + 20 + 42 = 71.5 USDT.
    const all = quoteBuy(asks, 100);
    expect(all.filled).toBe(false);
    expect(all.base).toBeCloseTo(3500, 6);
    expect(all.quote).toBeCloseTo(71.5, 6);
    expect(quoteBuy([], 10)).toEqual({ base: 0, quote: 0, average: null, worst: null, filled: false });
    const bids = normalizeLevels(DEPTH.data.bids, false);
    const sold = quoteSell(bids, 600);
    expect(sold.quote).toBeCloseTo(300 * 0.018 + 300 * 0.017, 9);
    expect(sold.filled).toBe(true);
    expect(quoteSell(bids, 5000).filled).toBe(false);
  });
});
