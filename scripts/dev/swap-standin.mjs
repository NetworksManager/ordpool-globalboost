#!/usr/bin/env node
/**
 * Stand-ins for SimpleSwap and Biconomy, for working on the /swap page without
 * an API key and without touching real money.
 *
 *   node scripts/dev/swap-standin.mjs            # listens on http://127.0.0.1:3900
 *
 * Then start the backend with:
 *
 *   SIMPLESWAP_API_URL=http://127.0.0.1:3900 SIMPLESWAP_API_KEY=standin-key \
 *   SIMPLESWAP_FIAT_API_KEY=standin-fiat-key BICONOMY_API_URL=http://127.0.0.1:3900
 *
 * It answers the requests the explorer makes (the documented SimpleSwap v3
 * paths and Biconomy's public tickers and depth) with made-up data. Exchanges
 * move from waiting to finished by themselves, about ten seconds a step, so the
 * progress display can be watched. Nothing here is real: no coins, no prices.
 */
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT || 3900);
const KEYS = { 'standin-key': 'crypto', 'standin-fiat-key': 'fiat' };
const STEP_MS = Number(process.env.STEP_MS || 10_000);
const STATUSES = ['waiting', 'confirming', 'exchanging', 'sending', 'finished'];

const coin = (name, ticker, network, usd, extra = {}) => ({
  name, ticker, network, contractAddress: null, isFiat: false, hasExtraId: false, extraId: '', precision: 8,
  validationAddress: null, validationExtra: null, warningsFrom: [], warningsTo: [], usd, ...extra,
});
const CRYPTO = [
  coin('Bitcoin', 'btc', 'btc', 61000, { validationAddress: '^(bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$' }),
  coin('Litecoin', 'ltc', 'ltc', 82, { validationAddress: '^(ltc1[a-z0-9]{25,62}|[LM3][a-km-zA-HJ-NP-Z1-9]{25,34})$' }),
  coin('Dogecoin', 'doge', 'doge', 0.12, { validationAddress: '^D[a-km-zA-HJ-NP-Z1-9]{25,34}$' }),
  coin('Ethereum', 'eth', 'eth', 3100, { validationAddress: '^0x[a-fA-F0-9]{40}$' }),
  coin('Tether', 'usdt', 'eth', 1, { precision: 6, validationAddress: '^0x[a-fA-F0-9]{40}$' }),
  coin('Tether', 'usdt', 'trx', 1, { precision: 6, validationAddress: '^T[a-km-zA-HJ-NP-Z1-9]{33}$' }),
  coin('Tether', 'usdt', 'bsc', 1, { precision: 6, validationAddress: '^0x[a-fA-F0-9]{40}$' }),
  coin('USD Coin', 'usdc', 'eth', 1, { precision: 6, validationAddress: '^0x[a-fA-F0-9]{40}$' }),
  coin('Solana', 'sol', 'sol', 150),
  coin('BNB', 'bnb', 'bsc', 580, { validationAddress: '^0x[a-fA-F0-9]{40}$' }),
  coin('Monero', 'xmr', 'xmr', 160),
  coin('XRP', 'xrp', 'xrp', 0.55, { hasExtraId: true, extraId: 'Destination tag', validationExtra: '^\\d{1,10}$', warningsTo: ['If the address belongs to an exchange, it needs its destination tag.'] }),
  coin('Tron', 'trx', 'trx', 0.13),
];
const FIAT = [coin('US Dollar', 'usd', 'usd', 1, { isFiat: true, precision: 2 }), coin('Euro', 'eur', 'eur', 1.08, { isFiat: true, precision: 2 })];
const id = (c) => `${c.ticker}:${c.network}`;
const exchanges = new Map();

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const ok = (res, result) => send(res, 200, { result, traceId: Math.random().toString(16).slice(2) });
const fail = (res, status, message) => send(res, status, { code: status, error: true, message, traceId: 'standin' });

function pair(q, list) {
  const from = list.find((c) => c.ticker === q.tickerFrom && c.network === q.networkFrom);
  const to = list.find((c) => c.ticker === q.tickerTo && c.network === q.networkTo);
  return from && to && from !== to ? { from, to } : null;
}
const minOf = (c) => +(25 / c.usd).toPrecision(2);
const quote = (p, amount) => +(((amount * p.from.usd) / p.to.usd) * 0.985).toPrecision(8);

function view(x) {
  const step = Math.min(STATUSES.length - 1, Math.floor((Date.now() - x.at) / STEP_MS));
  const status = STATUSES[step];
  return { ...x.body, status, updatedAt: new Date().toISOString(), txFrom: step >= 1 ? 'f'.repeat(64) : null, txTo: step >= 4 ? 'e'.repeat(64) : null };
}

createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const q = Object.fromEntries(url.searchParams);
  const path = url.pathname;

  // ---- Biconomy public market data (no key) ----
  if (path === '/api/v3/tickers') {
    return send(res, 200, { code: 0, message: 'Success', data: [
      { symbol: 'BTC_USDT', last: '61000', high: '62000', low: '60000', vol: '1200', deal: '73000000', change: '0.004', buy: '60999', sell: '61001' },
      { symbol: 'BSTY_USDT', last: '0.0185', high: '0.0201', low: '0.0172', vol: '4100.5', deal: '75.2', change: '-0.031', buy: '0.0178', sell: '0.0192' },
    ] });
  }
  if (path === '/api/v3/depth') {
    return send(res, 200, { code: 0, message: 'Success', data: {
      asks: [['0.0192', '420'], ['0.0198', '800'], ['0.0205', '1500'], ['0.0220', '3000'], ['0.0250', '6000']],
      bids: [['0.0178', '350'], ['0.0171', '900'], ['0.0160', '2500'], ['0.0150', '5000']],
    } });
  }

  // ---- SimpleSwap v3 (x-api-key) ----
  if (!path.startsWith('/v3/')) return fail(res, 404, 'Not found');
  const kind = KEYS[req.headers['x-api-key']];
  if (!kind) return fail(res, 401, 'Wrong API key');
  const list = kind === 'fiat' ? [...FIAT, ...CRYPTO] : CRYPTO;

  if (req.method === 'GET' && path === '/v3/currencies') return ok(res, list.map(({ usd, ...c }) => c));
  const pairs = /^\/v3\/pairs\/([^/]+)\/([^/]+)$/.exec(path);
  if (req.method === 'GET' && pairs) {
    const me = list.find((c) => c.ticker === pairs[1] && c.network === pairs[2]);
    if (!me) return fail(res, 404, 'Ticker not found');
    return ok(res, { [id(me)]: list.filter((c) => c !== me && !(me.isFiat && c.isFiat)).map(id) });
  }
  if (req.method === 'GET' && (path === '/v3/ranges' || path === '/v3/estimates')) {
    const p = pair(q, list);
    if (!p) return fail(res, 404, 'Pair not found');
    if (path === '/v3/ranges') return ok(res, { min: String(minOf(p.from)), max: null });
    const amount = Number(q.amount);
    if (!(amount >= minOf(p.from))) return fail(res, 422, 'Amount is out of range');
    return ok(res, { estimatedAmount: String(quote(p, amount)), rateId: q.fixed === 'true' ? 'standin-rate-1' : null, validUntil: null });
  }
  if (req.method === 'POST' && path === '/v3/exchanges') {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      let b;
      try { b = JSON.parse(raw); } catch { return fail(res, 400, 'Request parameters are not valid'); }
      const p = pair(b, list);
      if (!p) return fail(res, 404, 'Pair not found');
      const amount = Number(b.amount);
      if (!(amount >= minOf(p.from))) return fail(res, 422, 'Amount is out of range');
      if (!b.addressTo) return fail(res, 400, 'addressTo is required');
      const publicId = Math.random().toString(36).slice(2, 12);
      const deposit = p.from.ticker === 'btc' ? 'bc1qstandindepositaddressxxxxxxxxxxxxxxxxxxxxx' : `${p.from.ticker}-standin-deposit-${publicId}`;
      const body = {
        id: publicId, type: b.fixed ? 'fixed' : 'floating', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), validUntil: null,
        tickerFrom: p.from.ticker, networkFrom: p.from.network, tickerTo: p.to.ticker, networkTo: p.to.network,
        // As in SimpleSwap's reference: expectedAmount is what was asked for, amountFrom what has arrived.
        expectedAmount: String(b.amount), amountFrom: '0', amountTo: String(quote(p, amount)),
        addressFrom: p.from.isFiat ? null : deposit, extraIdFrom: p.from.hasExtraId ? '12345' : '',
        addressTo: b.addressTo, extraIdTo: b.extraIdTo || '', userRefundAddress: b.userRefundAddress, userRefundExtraId: b.userRefundExtraId,
        redirectUrl: p.from.isFiat ? 'https://example.com/standin-payment-page' : null,
      };
      exchanges.set(publicId, { at: Date.now(), body, kind });
      ok(res, view(exchanges.get(publicId)));
    });
    return;
  }
  const one = /^\/v3\/exchanges\/([^/]+)$/.exec(path);
  if (req.method === 'GET' && one) {
    const x = exchanges.get(one[1]);
    return x && x.kind === kind ? ok(res, view(x)) : fail(res, 404, 'Exchange not found');
  }
  return fail(res, 404, 'Not found');
}).listen(PORT, '127.0.0.1', () => console.log(`SimpleSwap and Biconomy stand-ins on http://127.0.0.1:${PORT} (keys: ${Object.keys(KEYS).join(', ')})`));
