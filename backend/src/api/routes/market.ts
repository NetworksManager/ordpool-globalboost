/**
 * Marketplace API. The explorer stores seller-signed offers and helps both
 * sides build their transaction; it never holds keys or coins. See
 * docs/MARKETPLACE.md for the design and what has to be trusted.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { config } from '../../config.js';
import { query, one, withTransaction } from '../../db/index.js';
import { rpc } from '../../lib/rpc.js';
import { log } from '../../lib/log.js';
import {
  MARKET_NETWORKS, MarketError, buildListingPsbt, buildPurchasePsbt, signedTransactionHex, verifyListingPsbt,
  type Coin, type MarketNetwork, type Outpoint,
} from '../../lib/market.js';
import { syncListings } from '../../market/sync.js';
import { chainName, badRequest, notFound, intParam, HttpError, type ApiContext } from '../context.js';
import { CARD_COLUMNS, cards, findInscription } from './inscriptions.js';

const STATUSES = ['active', 'sold', 'moved', 'delisted'];
const SORTS: Record<string, string> = {
  newest: 'l.created_at DESC, l.id DESC',
  oldest: 'l.created_at ASC, l.id ASC',
  price_asc: 'l.price ASC, l.id DESC',
  price_desc: 'l.price DESC, l.id DESC',
  number: 'i.number ASC',
};
const FUNDING_TYPES = ['witness_v1_taproot', 'witness_v0_keyhash'];

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** A seller would hand over more BSTY than they are paid: almost certainly a mistake. */
function checkPostage(postage: number, price: number) {
  if (postage > price) {
    throw badRequest(`This output carries ${postage.toLocaleString('en-US')} boosts, more than the price. They would go to the buyer with the inscription. Send the inscription to an output with a small amount first, or raise the price.`);
  }
}
const lower = (address: string) => (/^(gb|gbrt|tb)1/i.test(address) ? address.toLowerCase() : address);

async function network(): Promise<{ net: MarketNetwork; chain: Awaited<ReturnType<typeof chainName>> }> {
  const chain = await chainName();
  const net = MARKET_NETWORKS[chain];
  if (!net) throw new HttpError(501, `The marketplace is not available on ${chain}`);
  return { net, chain };
}

/** Runs marketplace logic and turns its user-facing errors into 400 responses. */
function guard<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof MarketError) throw badRequest(err.message);
    throw err;
  }
}

function listingJson(l: any, card: unknown, pending: boolean, withPsbt = false) {
  return {
    id: Number(l.id),
    status: l.status as string,
    price: Number(l.price),
    postage: Number(l.postage),
    seller: l.seller as string,
    payout: l.payout as string,
    outpoint: { txid: l.txid as string, vout: l.vout as number },
    createdAt: new Date(l.created_at).toISOString(),
    updatedAt: new Date(l.updated_at).toISOString(),
    closed: l.closed_txid ? { txid: l.closed_txid as string, height: l.closed_height as number | null } : null,
    /** A transaction spending this output is waiting in the mempool: it is being bought or moved. */
    pending,
    inscription: card,
    ...(withPsbt ? { psbt: l.psbt as string } : {}),
  };
}

export default async function marketRoutes(app: FastifyInstance, ctx: ApiContext, onBlock: (cb: () => void) => void) {
  if (!config.market.enabled) {
    const off = async () => { throw new HttpError(501, 'The marketplace is turned off on this explorer'); };
    app.get('/api/v1/market/*', off);
    app.post('/api/v1/market/*', off);
    return;
  }
  const refresh = () => void syncListings().catch((err) => log.warn({ err: (err as Error).message }, 'marketplace sync failed'));
  onBlock(refresh);
  refresh();

  const cardsFor = async (ids: string[]) => {
    if (!ids.length) return new Map<string, unknown>();
    const chain = await chainName();
    const rows = await query(`SELECT ${CARD_COLUMNS} FROM inscriptions WHERE id = ANY($1::text[])`, [ids]);
    return new Map(cards(rows, chain).map((c: any) => [c.id as string, c]));
  };

  /** The output that holds an inscription now, checked for listing or buying. */
  const liveOutput = async (inscriptionId: string): Promise<{ inscription: any; outpoint: Outpoint; owner: string }> => {
    const r = await findInscription(inscriptionId);
    if (!r) throw notFound('Inscription');
    if (r.lost || !r.location_txid) throw badRequest('This inscription was lost to fees or burned, so it cannot be traded');
    const o = await one<{ value: string; script_hex: string; script_type: string; spent_txid: string | null; address: string | null }>(
      'SELECT value, script_hex, script_type, spent_txid, address FROM outputs WHERE txid = $1 AND vout = $2',
      [r.location_txid, r.location_vout],
    );
    if (!o || o.spent_txid) throw new HttpError(409, 'The explorer is still catching up with this inscription. Try again in a moment.');
    if (ctx.mempool.isSpentInMempool(r.location_txid, r.location_vout)) throw new HttpError(409, 'This inscription is being moved right now (a transaction is waiting in the mempool)');
    if (o.script_type !== 'witness_v1_taproot' || !o.address) throw badRequest('The inscription has to sit on a Taproot (gb1p…) address to be listed. Send it to one first.');
    return { inscription: r, owner: o.address, outpoint: { txid: r.location_txid, vout: r.location_vout, value: Number(o.value), scriptHex: o.script_hex } };
  };

  /** Listings, newest first by default. Filters: status, kind, collection (parent id), metaprotocol, seller, q, minPrice, maxPrice. */
  app.get('/api/v1/market/listings', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const limit = intParam(q.limit, 24, 1, 100);
    const page = intParam(q.page, 0);
    const status = q.status ?? 'active';
    if (!STATUSES.includes(status)) throw badRequest(`status must be one of ${STATUSES.join(', ')}`);
    const where = ['l.status = $1'];
    const params: unknown[] = [status];
    const add = (sql: string, value: unknown) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
    // An offer stops being good the moment its output is spent, even before the next sweep.
    if (status === 'active') where.push('EXISTS (SELECT 1 FROM outputs o WHERE o.txid = l.txid AND o.vout = l.vout AND o.spent_txid IS NULL)');
    if (q.kind) add('i.content_kind = ?', q.kind);
    if (q.collection) add('i.parents @> ARRAY[?]::text[]', q.collection.toLowerCase());
    if (q.metaprotocol) add('i.metaprotocol = ?', q.metaprotocol);
    if (q.seller) add('l.seller = ?', lower(q.seller));
    if (q.q) add("(i.title ILIKE ? OR i.metaprotocol ILIKE ?)".replace(/\?/g, `$${params.length + 1}`), `%${q.q.trim().slice(0, 80).replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    if (q.minPrice) add('l.price >= ?', intParam(q.minPrice, 0));
    if (q.maxPrice) add('l.price <= ?', intParam(q.maxPrice, 0));
    const order = SORTS[q.sort ?? 'newest'];
    if (!order) throw badRequest(`sort must be one of ${Object.keys(SORTS).join(', ')}`);
    const from = 'FROM market_listings l JOIN inscriptions i ON i.id = l.inscription_id';
    const rows = await query(
      `SELECT l.* ${from} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, page * limit],
    );
    const stats = await one<{ n: number; floor: string | null }>(`SELECT count(*)::int AS n, min(l.price) AS floor ${from} WHERE ${where.join(' AND ')}`, params);
    const byId = await cardsFor(rows.map((r) => r.inscription_id));
    return {
      total: stats?.n ?? 0,
      floor: stats?.floor === null || stats?.floor === undefined ? null : Number(stats.floor),
      page,
      limit,
      items: rows.map((l) => listingJson(l, byId.get(l.inscription_id) ?? null, ctx.mempool.isSpentInMempool(l.txid, l.vout))),
    };
  });

  /** One listing with the signed offer, everything on the same output, and whether the offer still checks out. */
  app.get('/api/v1/market/listings/:id', async (req) => {
    const { id } = req.params as { id: string };
    const l = await one('SELECT * FROM market_listings WHERE id = $1', [intParam(id, -1)]);
    if (!l) throw notFound('Listing');
    const { net, chain } = await network();
    const onOutput = await query(`SELECT ${CARD_COLUMNS} FROM inscriptions WHERE location_txid = $1 AND location_vout = $2 ORDER BY number`, [l.txid, l.vout]);
    const byId = await cardsFor([l.inscription_id]);
    const o = await one<{ value: string; script_hex: string; spent_txid: string | null }>('SELECT value, script_hex, spent_txid FROM outputs WHERE txid = $1 AND vout = $2', [l.txid, l.vout]);
    // Re-checked on every view, so a page never shows "verified" from memory.
    let verified = false;
    if (o && !o.spent_txid) {
      try {
        verifyListingPsbt(l.psbt, { txid: l.txid, vout: l.vout, value: Number(o.value), scriptHex: o.script_hex }, net);
        verified = onOutput.some((i) => i.id === l.inscription_id);
      } catch { verified = false; }
    }
    return {
      ...listingJson(l, byId.get(l.inscription_id) ?? null, ctx.mempool.isSpentInMempool(l.txid, l.vout), true),
      verified,
      /** Every inscription on the offered output: a buyer receives all of them. */
      onOutput: cards(onOutput, chain),
    };
  });

  /** The active listing of an inscription, and its earlier ones. */
  app.get('/api/v1/market/inscription/:id', async (req) => {
    const { id } = req.params as { id: string };
    const r = await findInscription(id);
    if (!r) throw notFound('Inscription');
    const rows = await query('SELECT * FROM market_listings WHERE inscription_id = $1 ORDER BY created_at DESC LIMIT 50', [r.id]);
    const json = rows.map((l) => listingJson(l, null, ctx.mempool.isSpentInMempool(l.txid, l.vout)));
    return { id: r.id, active: json.find((l) => l.status === 'active') ?? null, history: json.filter((l) => l.status !== 'active') };
  });

  /** Step 1 of selling: the unsigned offer for the owner's wallet. */
  app.get('/api/v1/market/sell/prepare', async (req) => {
    const q = req.query as { inscription?: string; price?: string; payout?: string };
    if (!q.inscription || !q.payout) throw badRequest('inscription, price and payout are required');
    const price = intParam(q.price, -1);
    const { net } = await network();
    const live = await liveOutput(q.inscription);
    const psbt = guard(() => buildListingPsbt({ outpoint: live.outpoint, payout: q.payout!, price, net }));
    checkPostage(live.outpoint.value, price);
    const others = await one<{ n: number }>('SELECT count(*)::int AS n FROM inscriptions WHERE location_txid = $1 AND location_vout = $2', [live.outpoint.txid, live.outpoint.vout]);
    return {
      psbt,
      sighash: 'SINGLE|ANYONECANPAY',
      inscription: { id: live.inscription.id, number: live.inscription.number },
      owner: live.owner,
      outpoint: { txid: live.outpoint.txid, vout: live.outpoint.vout },
      /** Boosts that sit with the inscription. They go to the buyer with it. */
      postage: live.outpoint.value,
      inscriptionsOnOutput: others?.n ?? 1,
      price,
      payout: q.payout,
    };
  });

  /** Step 2 of selling: the signed offer. Replaces the seller's earlier offer for the same output. */
  app.post('/api/v1/market/listings', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const body = (req.body ?? {}) as { inscription?: unknown; psbt?: unknown };
    if (typeof body.inscription !== 'string' || typeof body.psbt !== 'string') throw badRequest('Send {"inscription": "<id>", "psbt": "<signed PSBT, base64>"}');
    const { net } = await network();
    const live = await liveOutput(body.inscription);
    const v = guard(() => verifyListingPsbt(body.psbt as string, live.outpoint, net));
    checkPostage(live.outpoint.value, v.price);
    const token = randomBytes(24).toString('hex');
    const psbtText = (body.psbt as string).replace(/\s+/g, '');
    // One active offer per output: an earlier one by the same owner is replaced.
    const row = await withTransaction(async (db) => {
      await query("UPDATE market_listings SET status = 'delisted', updated_at = now() WHERE txid = $1 AND vout = $2 AND status = 'active'", [live.outpoint.txid, live.outpoint.vout], db);
      return one<{ id: string }>(
        `INSERT INTO market_listings (inscription_id, txid, vout, seller, payout, price, postage, psbt, manage_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [live.inscription.id, live.outpoint.txid, live.outpoint.vout, live.owner, v.payout, v.price, live.outpoint.value, psbtText, sha256(token)],
        db,
      );
    });
    return { id: Number(row!.id), price: v.price, payout: v.payout, manageToken: token };
  });

  /**
   * Hides a listing. This does not cancel the signed offer: anyone who copied
   * it can still use it until the inscription moves to another output.
   */
  app.post('/api/v1/market/listings/:id/delist', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { token?: unknown };
    const l = await one<{ id: string; manage_hash: string; status: string }>('SELECT id, manage_hash, status FROM market_listings WHERE id = $1', [intParam(id, -1)]);
    if (!l) throw notFound('Listing');
    const given = Buffer.from(sha256(typeof body.token === 'string' ? body.token.trim() : ''), 'hex');
    if (!timingSafeEqual(given, Buffer.from(l.manage_hash, 'hex'))) throw new HttpError(403, 'That is not the manage code of this listing');
    if (l.status === 'active') await query("UPDATE market_listings SET status = 'delisted', updated_at = now() WHERE id = $1", [l.id]);
    return { id: Number(l.id), status: l.status === 'active' ? 'delisted' : l.status };
  });

  /** Step 1 of buying: the transaction for the buyer's wallet to sign. */
  app.post('/api/v1/market/listings/:id/buy', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { payFrom?: unknown; receive?: unknown; feeRate?: unknown };
    if (typeof body.payFrom !== 'string' || typeof body.receive !== 'string') throw badRequest('Send {"payFrom": "<your address>", "receive": "<address for the inscription>", "feeRate": 2}');
    const feeRate = Number(body.feeRate ?? ctx.mempool.summary.recommended?.halfHourFee ?? 1);
    const l = await one('SELECT * FROM market_listings WHERE id = $1', [intParam(id, -1)]);
    if (!l) throw notFound('Listing');
    if (l.status !== 'active') throw new HttpError(409, `This listing is ${l.status}`);
    const { net } = await network();
    const live = await liveOutput(l.inscription_id);
    if (live.outpoint.txid !== l.txid || live.outpoint.vout !== l.vout) throw new HttpError(409, 'The inscription has moved since it was listed');
    const payFrom = lower(body.payFrom.trim());
    // Coins of the paying address that are confirmed, unspent, not being spent, and hold no inscription.
    const rows = await query<{ txid: string; vout: number; value: string; script_hex: string; script_type: string }>(
      `SELECT o.txid, o.vout, o.value, o.script_hex, o.script_type FROM outputs o
        WHERE o.address = $1 AND o.spent_txid IS NULL
          AND NOT EXISTS (SELECT 1 FROM inscriptions i WHERE i.location_txid = o.txid AND i.location_vout = o.vout)
        ORDER BY o.value DESC LIMIT 500`,
      [payFrom],
    );
    const coins: Coin[] = rows
      .filter((r) => FUNDING_TYPES.includes(r.script_type) && !ctx.mempool.isSpentInMempool(r.txid, r.vout))
      .map((r) => ({ txid: r.txid, vout: r.vout, value: Number(r.value), scriptHex: r.script_hex, type: r.script_type }));
    const built = guard(() => buildPurchasePsbt({ listingPsbt: l.psbt, outpoint: live.outpoint, coins, payFrom, receive: (body.receive as string).trim(), feeRate, net }));
    return {
      psbt: built.psbt,
      price: built.price,
      fee: built.plan.fee,
      vsize: built.plan.vsize,
      feeRate,
      /** What leaves the paying address for good: the price and the fee. */
      cost: built.price + built.plan.fee,
      inputs: [
        ...built.plan.pads.map((c) => ({ txid: c.txid, vout: c.vout, value: c.value, role: 'lines the inscription up, comes back' })),
        { txid: l.txid, vout: l.vout, value: live.outpoint.value, role: "seller's inscription" },
        ...built.plan.payments.map((c) => ({ txid: c.txid, vout: c.vout, value: c.value, role: 'payment' })),
      ],
      outputs: built.outputs,
    };
  });

  /** Broadcasts a signed purchase: the PSBT the wallet gave back, or the raw transaction. */
  app.post('/api/v1/market/broadcast', { bodyLimit: 2 * 1024 * 1024, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const body = (req.body ?? {}) as { signed?: unknown };
    if (typeof body.signed !== 'string' || !body.signed.trim()) throw badRequest('Send {"signed": "<signed PSBT or raw transaction>"}');
    const txHex = guard(() => signedTransactionHex(body.signed as string));
    const txid = await rpc.call<string>('sendrawtransaction', txHex);
    return { txid };
  });
}
