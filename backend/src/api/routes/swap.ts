/**
 * Getting BSTY (/swap). The explorer holds a key or a coin in none of the ways.
 * See docs/SWAP.md for what each one asks you to trust. The treasury desk, the
 * way for a card, has its routes in treasury.ts; the three here:
 *
 *  - Atomic swaps in GlobalBoost Burner (trustless): the explorer is a notice
 *    board for offers and for the answers to them. Everything else happens in
 *    the two wallets and on the two chains.
 *  - SimpleSwap (a third party): requests are passed on with the operator's
 *    affiliate key, which stays on the server.
 *  - Biconomy (an exchange, the optional way): public market data is shown.
 *    Nothing is traded.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { config } from '../../config.js';
import { query, one } from '../../db/index.js';
import { Biconomy, quoteBuy, quoteSell } from '../../lib/biconomy.js';
import { ProviderError, SimpleSwap, parseAddressText, parseAmount, parseCurrencyId } from '../../lib/simpleswap.js';
import { BOARD_NETS, BoardError, POLICY, decodeAnswer, decodeOffer, isBoardNet, rate, type BoardOffer } from '../../lib/swapboard.js';
import { HttpError, badRequest, intParam, notFound } from '../context.js';

export interface SwapDeps {
  simpleswap: SimpleSwap;
  biconomy: Biconomy | null;
  /** The notice board needs the database. */
  board: boolean;
  forwardClientIp: boolean;
  maxOpenOffers: number;
  now: () => number;
}

let shared: SimpleSwap | null = null;
/** One SimpleSwap client for every route that uses it, so its short memory (currencies, which key made which exchange) is one. */
export function sharedSimpleSwap(): SimpleSwap {
  const s = config.swap.simpleswap;
  return (shared ??= new SimpleSwap({ apiUrl: s.apiUrl, apiKey: s.apiKey, fiatApiKey: s.fiatApiKey, timeoutMs: s.timeoutMs }));
}

export function defaultSwapDeps(): SwapDeps {
  const s = config.swap;
  return {
    simpleswap: sharedSimpleSwap(),
    biconomy: s.biconomy.enabled ? new Biconomy({ apiUrl: s.biconomy.apiUrl, symbol: s.biconomy.symbol, timeoutMs: s.biconomy.timeoutMs }) : null,
    board: s.board.enabled,
    forwardClientIp: s.simpleswap.forwardClientIp,
    maxOpenOffers: s.board.maxOpen,
    now: Date.now,
  };
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const MAX_ANSWERS = 20;
const EXCHANGE_ID = /^[A-Za-z0-9_-]{4,64}$/;
const SORTS: Record<string, string> = {
  newest: 'o.created_at DESC, o.id DESC',
  // The most of what the maker gives for what the maker asks: the best deal for a taker first.
  rate: '(o.want_amount::float8 / o.give_amount::float8) ASC, o.id DESC',
  amount: 'o.give_amount DESC, o.id DESC',
};

/** Runs provider or board logic and turns its user-facing errors into API errors. */
async function shown<T>(fn: () => Promise<T> | T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ProviderError) throw new HttpError(err.status, err.message);
    if (err instanceof BoardError) throw badRequest(err.message);
    throw err;
  }
}

const side = (net: string, amount: number) => ({ net, ticker: isBoardNet(net) ? BOARD_NETS[net].ticker : net.toUpperCase(), name: isBoardNet(net) ? BOARD_NETS[net].name : net, amount });

function offerJson(o: any) {
  return {
    id: Number(o.id),
    status: o.status as string,
    hash: o.hash as string,
    /** What the maker locks and a taker gets, in the smallest unit of that coin. */
    give: side(o.give_net, Number(o.give_amount)),
    /** What the maker asks for and a taker locks. */
    want: side(o.want_net, Number(o.want_amount)),
    expires: Math.floor(new Date(o.expires_at).getTime() / 1000),
    takerWindow: o.taker_window as number,
    gap: o.gap as number,
    createdAt: new Date(o.created_at).toISOString(),
    answers: Number(o.answers ?? 0),
    /** The offer as GlobalBoost Burner wrote it. Open it there with #/swap/o/<offer>. */
    offer: o.payload as string,
  };
}

const storedOffer = (o: any): BoardOffer => ({
  hash: o.hash,
  give: { net: o.give_net, amount: Number(o.give_amount) },
  want: { net: o.want_net, amount: Number(o.want_amount) },
  expires: Math.floor(new Date(o.expires_at).getTime() / 1000),
  takerWindow: o.taker_window,
  gap: o.gap,
  payload: o.payload,
});

export default async function swapRoutes(app: FastifyInstance, deps: SwapDeps = defaultSwapDeps()) {
  const { simpleswap, biconomy } = deps;
  const seconds = () => Math.floor(deps.now() / 1000);

  // ---- SimpleSwap: a third party does the swap ----

  /** Every currency SimpleSwap swaps, with the network it lives on. */
  app.get('/api/v1/swap/currencies', async (_req, reply) => {
    const currencies = await shown(() => simpleswap.currencies());
    reply.header('Cache-Control', 'public, max-age=300');
    return { provider: 'simpleswap', fiat: simpleswap.fiatEnabled, total: currencies.length, currencies };
  });

  /** What one currency can be swapped to. */
  app.get('/api/v1/swap/pairs', async (req, reply) => {
    const q = req.query as { from?: string; fixed?: string };
    const from = await shown(() => parseCurrencyId(q.from));
    const fixed = q.fixed === 'true' || q.fixed === '1';
    const to = await shown(() => simpleswap.pairs(from, fixed));
    reply.header('Cache-Control', 'public, max-age=120');
    return { from: `${from.ticker}:${from.network}`, fixed, to };
  });

  /** What would arrive for an amount, and the smallest and largest amount the pair takes. */
  app.get('/api/v1/swap/estimate', { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } }, async (req) => {
    const q = req.query as { from?: string; to?: string; amount?: string; fixed?: string };
    return shown(() => simpleswap.estimate({ from: parseCurrencyId(q.from), to: parseCurrencyId(q.to), amount: parseAmount(q.amount), fixed: q.fixed === 'true' || q.fixed === '1' }));
  });

  const clientIp = (req: FastifyRequest) => (deps.forwardClientIp ? req.ip : null);

  /** Starts an exchange at SimpleSwap. The answer has the address to send the coins to. */
  app.post('/api/v1/swap/exchanges', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    return shown(() => simpleswap.create({
      from: parseCurrencyId(b.from),
      to: parseCurrencyId(b.to),
      amount: parseAmount(b.amount),
      fixed: b.fixed === true,
      addressTo: parseAddressText(b.addressTo, 'the address that should receive the coins', true),
      extraIdTo: parseAddressText(b.extraIdTo, 'the memo or tag of the receiving address', false),
      refundAddress: parseAddressText(b.refundAddress, 'the refund address', false),
      refundExtraId: parseAddressText(b.refundExtraId, 'the memo or tag of the refund address', false),
      rateId: typeof b.rateId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(b.rateId) ? b.rateId : null,
    }, clientIp(req)));
  });

  /** Where an exchange stands. Anybody who has its id can ask, as on SimpleSwap's own site. */
  app.get('/api/v1/swap/exchanges/:id', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = req.params as { id: string };
    if (!EXCHANGE_ID.test(id)) throw badRequest('That is not an exchange id.');
    return shown(() => simpleswap.exchange(id));
  });

  // ---- Biconomy: an exchange lists BSTY against USDT ----

  /**
   * The BSTY market there, and what `spend` USDT would buy (or `sell` BSTY
   * would bring) against the order book right now, before the exchange's fees.
   */
  app.get('/api/v1/swap/bsty-market', async (req, reply) => {
    if (!biconomy) throw new HttpError(501, 'Exchange prices are turned off on this explorer');
    const q = req.query as { spend?: string; sell?: string };
    const m = await biconomy.market();
    const amount = (v: string | undefined) => (v && /^\d{1,15}(\.\d{1,12})?$/.test(v) && Number(v) > 0 ? Number(v) : null);
    const spend = amount(q.spend);
    const sell = amount(q.sell);
    reply.header('Cache-Control', 'public, max-age=20');
    return {
      exchange: 'biconomy',
      tradeUrl: config.swap.biconomy.tradeUrl,
      ...m,
      asks: m.asks.slice(0, 15),
      bids: m.bids.slice(0, 15),
      /** Everything on offer in the part of the book that was read. */
      depth: { askBase: m.asks.reduce((s, [, a]) => s + a, 0), bidBase: m.bids.reduce((s, [, a]) => s + a, 0) },
      buy: spend !== null && m.available ? quoteBuy(m.asks, spend) : null,
      sell: sell !== null && m.available ? quoteSell(m.bids, sell) : null,
    };
  });

  // ---- Atomic swaps: a notice board for offers made in GlobalBoost Burner ----

  if (!deps.board) {
    const off = async () => { throw new HttpError(501, 'The swap board is turned off on this explorer'); };
    app.get('/api/v1/swap/offers', off);
    app.get('/api/v1/swap/offers/*', off);
    app.post('/api/v1/swap/offers', off);
    app.post('/api/v1/swap/offers/*', off);
    return;
  }

  const OPEN = "o.status = 'open' AND o.expires_at > to_timestamp($1)";
  const WITH_ANSWERS = '(SELECT count(*) FROM swap_answers a WHERE a.offer_id = o.id)::int AS answers';

  const findOffer = async (id: string) => {
    const o = await one(`SELECT o.*, ${WITH_ANSWERS} FROM swap_offers o WHERE o.id = $1`, [intParam(id, -1)]);
    if (!o) throw notFound('Offer');
    return o;
  };
  const isOpen = (o: any) => o.status === 'open' && new Date(o.expires_at).getTime() > deps.now();
  const checkToken = (o: any, token: unknown) => {
    const given = Buffer.from(sha256(typeof token === 'string' ? token.trim() : ''), 'hex');
    if (!timingSafeEqual(given, Buffer.from(o.manage_hash, 'hex'))) throw new HttpError(403, 'That is not the manage code of this offer');
  };

  /**
   * Open offers. `give` and `want` are the maker's side: give=bsty lists people
   * who sell BSTY, want=bsty people who buy it. sort: rate (best for a taker
   * first), newest or amount.
   */
  app.get('/api/v1/swap/offers', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const limit = intParam(q.limit, 24, 1, 100);
    const page = intParam(q.page, 0);
    const where = [OPEN];
    const params: unknown[] = [seconds()];
    for (const [column, value] of [['give_net', q.give], ['want_net', q.want]] as const) {
      if (!value) continue;
      if (!isBoardNet(value)) throw badRequest(`give and want are one of ${Object.keys(BOARD_NETS).join(', ')}`);
      params.push(value);
      where.push(`o.${column} = $${params.length}`);
    }
    const order = SORTS[q.sort ?? 'rate'];
    if (!order) throw badRequest(`sort must be one of ${Object.keys(SORTS).join(', ')}`);
    const rows = await query(`SELECT o.*, ${WITH_ANSWERS} FROM swap_offers o WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, page * limit]);
    const total = await one<{ n: number }>(`SELECT count(*)::int AS n FROM swap_offers o WHERE ${where.join(' AND ')}`, params);
    return { total: total?.n ?? 0, page, limit, items: rows.map(offerJson) };
  });

  app.get('/api/v1/swap/offers/:id', async (req) => {
    const o = await findOffer((req.params as { id: string }).id);
    return { ...offerJson(o), open: isOpen(o) };
  });

  /** Puts an offer on the board. Body {"offer": "<the link or text from GlobalBoost Burner>"}. */
  app.post('/api/v1/swap/offers', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const body = (req.body ?? {}) as { offer?: unknown };
    if (typeof body.offer !== 'string') throw badRequest('Send {"offer": "<the offer link from GlobalBoost Burner>"}');
    const offer = await shown(() => decodeOffer(body.offer as string, seconds()));
    // Old rows are of no use to anybody.
    await query("DELETE FROM swap_offers WHERE expires_at < now() - interval '30 days' OR (status = 'closed' AND closed_at < now() - interval '30 days')");
    const open = await one<{ n: number }>(`SELECT count(*)::int AS n FROM swap_offers o WHERE ${OPEN}`, [seconds()]);
    if ((open?.n ?? 0) >= deps.maxOpenOffers) throw new HttpError(503, 'The board is full right now. Try again later, or send your offer to somebody directly.');
    const token = randomBytes(24).toString('hex');
    const row = await one(
      `INSERT INTO swap_offers (hash, payload, give_net, give_amount, want_net, want_amount, expires_at, taker_window, gap, manage_hash)
       VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7), $8, $9, $10)
       ON CONFLICT (hash) DO NOTHING RETURNING *`,
      [offer.hash, offer.payload, offer.give.net, offer.give.amount, offer.want.net, offer.want.amount, offer.expires, offer.takerWindow, offer.gap, sha256(token)],
    );
    if (!row) throw new HttpError(409, 'This offer is on the board already, or was before. To list again, make a new offer in GlobalBoost Burner.');
    return { ...offerJson(row), rate: rate(offer), manageToken: token };
  });

  /**
   * A taker's answer to an offer. Body {"answer": "<the link or text GlobalBoost
   * Burner shows after taking the offer>"}. Only the maker can read answers.
   */
  app.post('/api/v1/swap/offers/:id/answers', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const body = (req.body ?? {}) as { answer?: unknown };
    if (typeof body.answer !== 'string') throw badRequest('Send {"answer": "<the answer link from GlobalBoost Burner>"}');
    const o = await findOffer((req.params as { id: string }).id);
    if (!isOpen(o)) throw new HttpError(409, 'This offer is no longer open');
    const answer = await shown(() => decodeAnswer(body.answer as string, storedOffer(o), seconds()));
    if (Number(o.answers) >= MAX_ANSWERS) throw new HttpError(409, 'This offer has enough answers already. Its maker decides which one to take.');
    await query('INSERT INTO swap_answers (offer_id, payload, taker_refund) VALUES ($1, $2, to_timestamp($3)) ON CONFLICT (offer_id, payload) DO NOTHING', [o.id, answer.payload, answer.takerRefund]);
    return { id: Number(o.id), received: true };
  });

  /** The answers to an offer, for its maker. Body {"token": "<manage code>"}. */
  app.post('/api/v1/swap/offers/:id/answers/read', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const o = await findOffer((req.params as { id: string }).id);
    checkToken(o, ((req.body ?? {}) as { token?: unknown }).token);
    const rows = await query('SELECT id, payload, taker_refund, created_at FROM swap_answers WHERE offer_id = $1 ORDER BY id', [o.id]);
    return {
      ...offerJson(o),
      open: isOpen(o),
      items: rows.map((a) => {
        const takerRefund = Math.floor(new Date(a.taker_refund).getTime() / 1000);
        return {
          id: Number(a.id),
          /** Open it in the maker's burner with #/swap/t/<answer>. */
          answer: a.payload as string,
          createdAt: new Date(a.created_at).toISOString(),
          takerRefund,
          /** The maker's burner only starts a swap while this much time is left. */
          usable: seconds() + POLICY.minTakerWindow < takerRefund,
        };
      }),
    };
  });

  /** Takes an offer off the board. Body {"token": "<manage code>"}. The offer text itself stays good until it expires. */
  app.post('/api/v1/swap/offers/:id/close', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const o = await findOffer((req.params as { id: string }).id);
    checkToken(o, ((req.body ?? {}) as { token?: unknown }).token);
    if (o.status === 'open') await query("UPDATE swap_offers SET status = 'closed', closed_at = now() WHERE id = $1", [o.id]);
    return { id: Number(o.id), status: 'closed' };
  });
}
