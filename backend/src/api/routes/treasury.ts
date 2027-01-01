/**
 * The treasury desk (docs/SWAP.md): orders for BSTY that the operator sells
 * out of its own stock.
 *
 * A buyer names an address and pays with a card or a coin through SimpleSwap,
 * which delivers the intake coin to the operator's own address. The explorer
 * writes the order down, follows the payment at SimpleSwap, works out what is
 * owed, and later finds the operator's payment to the buyer on the chain.
 *
 * The explorer holds no key here and sends nothing. The operator pays each
 * order from a wallet of its own. Off unless every TREASURY_ setting is there.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { config } from '../../config.js';
import { one, query } from '../../db/index.js';
import { log } from '../../lib/log.js';
import { ProviderError, type SimpleSwap, type SwapExchange, parseAddressText, parseAmount, parseCurrencyId } from '../../lib/simpleswap.js';
import { DeskError, afterExchange, deskSettings, owedBoosts, parseNote, withinLimits, type DeskSettings } from '../../lib/treasury.js';
import { HttpError, RE_HASH, badRequest, indexedTip, notFound } from '../context.js';
import { validateAddress } from './address.js';
import { sharedSimpleSwap } from './swap.js';

export interface TreasuryDeps {
  /** Null: the desk is off. */
  desk: DeskSettings | null;
  simpleswap: SimpleSwap;
  /** Is this an address GlobalBoost pays to? */
  validate: (address: string) => Promise<boolean>;
  /** Height of the newest block the explorer has indexed. */
  tip: () => Promise<number>;
  forwardClientIp: boolean;
}

export function defaultTreasuryDeps(): TreasuryDeps {
  const simpleswap = sharedSimpleSwap();
  const { desk, missing } = deskSettings(config.swap.desk, simpleswap.enabled);
  if (missing.length) log.warn({ missing }, 'TREASURY_ENABLED is on, but the treasury desk stays off until these are set');
  return {
    desk,
    simpleswap,
    validate: async (address) => {
      const v = await validateAddress(address);
      return v.valid && v.type !== 'pubkey';
    },
    tip: async () => (await indexedTip())?.height ?? 0,
    forwardClientIp: config.swap.simpleswap.forwardClientIp,
  };
}

const ORDER_ID = /^[A-Za-z0-9_-]{16,32}$/;
const MAX_BOOSTS = BigInt(Number.MAX_SAFE_INTEGER);
const sha = (text: string) => createHash('sha256').update(text).digest();

/** One row of treasury_orders, as the driver hands it over (64-bit numbers come as text). */
interface Row {
  id: string;
  status: string;
  created_at: Date;
  updated_at: Date;
  exchange_id: string;
  exchange_status: string;
  pay_from: string;
  pay_amount: string;
  intake: string;
  intake_expected: string | null;
  intake_received: string | null;
  rate: string;
  owed: string | null;
  address: string;
  due_height: number | null;
  due_at: Date | null;
  payout_txid: string | null;
  payout_vout: number | null;
  sent_at: Date | null;
  note: string | null;
}

/** Runs desk or provider logic and turns its user-facing errors into API errors. */
async function shown<T>(fn: () => Promise<T> | T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ProviderError) throw new HttpError(err.status, err.message);
    if (err instanceof DeskError) throw badRequest(err.message);
    throw err;
  }
}

const boosts = (value: bigint | null) => (value !== null && value > 0n && value <= MAX_BOOSTS ? Number(value) : null);

export default async function treasuryRoutes(app: FastifyInstance, deps: TreasuryDeps = defaultTreasuryDeps()) {
  const { simpleswap } = deps;

  const need = (): DeskSettings => {
    if (!deps.desk) throw new HttpError(501, 'The treasury desk is not switched on here.');
    return deps.desk;
  };
  const clientIp = (req: FastifyRequest) => (deps.forwardClientIp ? req.ip : null);
  /** The desk, if it takes new orders right now and takes this currency. */
  const taking = async (desk: DeskSettings, from: { ticker: string; network: string }): Promise<void> => {
    if (!desk.open) throw new HttpError(503, `${desk.name} takes no new orders at the desk right now. Orders already made go on as before.`);
    if (from.ticker === desk.intake.ticker && from.network === desk.intake.network) throw new DeskError(`The desk is paid in ${desk.intake.ticker.toUpperCase()} through a swap. With ${desk.intake.ticker.toUpperCase()} itself, use the swap board: person to person, nobody in between.`);
    const fiat = (await simpleswap.currencies()).some((c) => c.isFiat && c.ticker === from.ticker && c.network === from.network);
    if (fiat && !(desk.card && simpleswap.fiatEnabled)) throw new DeskError('The desk does not take card or bank payments. Pay with a coin.');
  };
  const load = (id: string) => one<Row>('SELECT * FROM treasury_orders WHERE id = $1', [id]);

  function view(o: Row, exchange: SwapExchange | null = null) {
    const paying = o.status === 'waiting' || o.status === 'paying';
    return {
      id: o.id,
      /** waiting (for the payment), paying (on its way), due (arrived: the desk owes BSTY), sent, failed, cancelled. */
      status: o.status,
      createdAt: new Date(o.created_at).toISOString(),
      updatedAt: new Date(o.updated_at).toISOString(),
      /** The payment: an exchange at SimpleSwap that delivers to the desk's own address. */
      pay: {
        from: o.pay_from,
        amount: o.pay_amount,
        exchangeId: o.exchange_id,
        exchangeStatus: o.exchange_status,
        /** Where to send a coin payment, while it is still awaited. */
        depositAddress: paying ? exchange?.from.depositAddress ?? null : null,
        depositExtraId: paying ? exchange?.from.depositExtraId ?? null : null,
        /** The payment provider's page, for a card or bank payment. */
        redirectUrl: paying ? exchange?.redirectUrl ?? null : null,
      },
      /** The coin the desk takes, what was expected of it and what arrived. */
      intake: { currency: o.intake, expected: o.intake_expected, received: o.intake_received },
      /** BSTY for one intake coin, fixed when the order was made. */
      rate: o.rate,
      /** What the desk owes, in boosts, once the payment has arrived. */
      owed: o.owed !== null ? Number(o.owed) : null,
      /** Before that: what it would owe if the expected amount arrives. */
      estimate: o.owed === null ? boosts(owedBoosts(o.intake_expected, o.rate)) : null,
      /** Where the BSTY goes. */
      address: o.address,
      payout: o.payout_txid ? { txid: o.payout_txid, vout: o.payout_vout, at: o.sent_at ? new Date(o.sent_at).toISOString() : null } : null,
      note: o.note,
      desk: deps.desk ? { name: deps.desk.name, hours: deps.desk.hours, contact: deps.desk.contact } : null,
    };
  }

  /**
   * The operator's payment, found on the chain: an output to the order's address worth exactly
   * what is owed, in a block since the order fell due, that no other order has counted.
   */
  async function settle(o: Row): Promise<Row | null> {
    const found = await one<{ txid: string; vout: number }>(
      `SELECT out.txid, out.vout
         FROM address_txs a JOIN outputs out ON out.txid = a.txid
        WHERE a.address = $1 AND a.block_height >= $2 AND a.received >= $3 AND out.address = $1 AND out.value = $3
          AND NOT EXISTS (SELECT 1 FROM treasury_orders t WHERE t.payout_txid = out.txid AND t.payout_vout = out.vout)
        ORDER BY a.block_height, a.block_index, out.vout LIMIT 1`,
      [o.address, o.due_height ?? 0, o.owed],
    );
    return found ? paid(o.id, found.txid, found.vout, ['due']) : null;
  }

  /** Writes a payout down. Null when another request got there first, or another order holds that output. */
  async function paid(id: string, txid: string, vout: number, from: string[]): Promise<Row | null> {
    try {
      return await one<Row>(
        `UPDATE treasury_orders SET status = 'sent', payout_txid = $2, payout_vout = $3, sent_at = now(), updated_at = now()
          WHERE id = $1 AND status = ANY($4) RETURNING *`,
        [id, txid, vout, from],
      );
    } catch (err) {
      if ((err as { code?: string }).code === '23505') return null;
      throw err;
    }
  }

  /** Brings an order up to date: the payment at SimpleSwap first, then the payout on the chain. */
  async function refresh(o: Row): Promise<{ row: Row; exchange: SwapExchange | null }> {
    let row = o;
    let exchange: SwapExchange | null = null;
    if (row.status === 'waiting' || row.status === 'paying') {
      try {
        exchange = await simpleswap.exchange(row.exchange_id);
      } catch {
        // SimpleSwap does not answer: what is written down stands, and the next look tries again.
      }
      if (exchange) {
        const next = afterExchange(exchange.status);
        if (next === 'due') {
          // amountTo is what SimpleSwap paid out, which is what reached the desk.
          const received = exchange.to.amount;
          const owed = boosts(owedBoosts(received, row.rate));
          row = (await one<Row>(
            `UPDATE treasury_orders SET status = 'due', exchange_status = $2, intake_received = $3, owed = $4, due_height = $5, due_at = now(), updated_at = now()
              WHERE id = $1 AND status IN ('waiting', 'paying') RETURNING *`,
            [row.id, exchange.status, received, owed, await deps.tip()],
          )) ?? (await load(row.id)) ?? row;
        } else if (next !== row.status || exchange.status !== row.exchange_status) {
          row = (await one<Row>(
            `UPDATE treasury_orders SET status = $2, exchange_status = $3, updated_at = now() WHERE id = $1 AND status IN ('waiting', 'paying') RETURNING *`,
            [row.id, next, exchange.status],
          )) ?? (await load(row.id)) ?? row;
        }
      }
    }
    if (row.status === 'due' && row.owed !== null) row = (await settle(row)) ?? row;
    return { row, exchange };
  }

  // ---- for buyers ----

  /** What an amount of a currency would buy: what SimpleSwap would deliver to the desk, times the desk's rate. */
  app.get('/api/v1/treasury/quote', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const desk = need();
    const q = req.query as { from?: string; amount?: string };
    return shown(async () => {
      const from = parseCurrencyId(q.from);
      const amount = parseAmount(q.amount);
      await taking(desk, from);
      const est = await simpleswap.estimate({ from, to: desk.intake, amount, fixed: false });
      const owed = boosts(owedBoosts(est.estimatedAmount, desk.rate));
      const problem = !est.estimatedAmount ? est.note ?? 'SimpleSwap cannot swap that amount right now.' : owed === null ? 'That amount is outside what the desk can pay out.' : withinLimits(desk, est.estimatedAmount);
      return {
        from: `${from.ticker}:${from.network}`,
        amount,
        /** What would reach the desk. An estimate: the rate of the swap floats until the payment is in. */
        intake: { currency: `${desk.intake.ticker}:${desk.intake.network}`, amount: est.estimatedAmount },
        rate: desk.rate,
        /** BSTY for that, in boosts. */
        bsty: owed,
        /** The smallest and largest amount SimpleSwap takes for this pair, in the currency paid with. */
        min: est.min,
        max: est.max,
        /** Why this amount would not work, in words, or null. */
        problem,
      };
    });
  });

  /** Opens an order: starts the payment at SimpleSwap, with the desk's address as its destination, and writes down where the BSTY goes. */
  app.post('/api/v1/treasury/orders', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req, reply) => {
    const desk = need();
    const b = (req.body ?? {}) as Record<string, unknown>;
    const row = await shown(async () => {
      const from = parseCurrencyId(b.from);
      const amount = parseAmount(b.amount);
      await taking(desk, from);
      const address = typeof b.address === 'string' ? b.address.trim() : '';
      if (!address || !(await deps.validate(address))) throw new DeskError('That is not a GlobalBoost address. The burner wallet shows yours under Receive: it starts with gb1.');
      const refund = parseAddressText(b.refundAddress, 'the refund address', false);

      const est = await simpleswap.estimate({ from, to: desk.intake, amount, fixed: false });
      if (!est.estimatedAmount) throw new DeskError(est.note ?? 'SimpleSwap cannot swap that amount right now.');
      const outside = withinLimits(desk, est.estimatedAmount);
      if (outside) throw new DeskError(outside);
      if (boosts(owedBoosts(est.estimatedAmount, desk.rate)) === null) throw new DeskError('That amount is outside what the desk can pay out.');

      const exchange = await simpleswap.create({ from, to: desk.intake, amount, fixed: false, addressTo: desk.address, extraIdTo: desk.extraId ?? undefined, refundAddress: refund ?? undefined }, clientIp(req));
      // The order is written down before anybody is shown where to pay: no payment without an order.
      const id = randomBytes(12).toString('base64url');
      const made = await one<Row>(
        `INSERT INTO treasury_orders (id, exchange_id, exchange_status, pay_from, pay_amount, intake, intake_expected, rate, address)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [id, exchange.id, exchange.status, `${from.ticker}:${from.network}`, amount, `${desk.intake.ticker}:${desk.intake.network}`, est.estimatedAmount, desk.rate, address],
      );
      return { made: made!, exchange };
    });
    reply.status(201);
    return view(row.made, row.exchange);
  });

  /** Where an order stands. Whoever has its id can ask; the id is long and random, and is the only way to it. */
  app.get('/api/v1/treasury/orders/:id', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = req.params as { id: string };
    if (!ORDER_ID.test(id)) throw badRequest('That is not an order id.');
    const o = await load(id);
    if (!o) throw notFound('Order');
    const { row, exchange } = await refresh(o);
    return view(row, exchange);
  });

  // ---- for the operator (the desk page). Every request carries the desk token. ----

  const operator = (req: FastifyRequest): DeskSettings => {
    const desk = need();
    const header = req.headers.authorization;
    const given = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!given || !timingSafeEqual(sha(given), sha(desk.adminToken))) throw new HttpError(401, 'That is not the desk token.');
    return desk;
  };
  const guarded = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

  /** The orders, newest first, brought up to date: what is due is what the operator has to send. */
  app.get('/api/v1/treasury/desk/orders', guarded, async (req) => {
    const desk = operator(req);
    // Orders nobody paid, and ones that were cancelled, are forgotten after sixty days. Paid ones stay: they are the desk's books.
    await query(`DELETE FROM treasury_orders WHERE status IN ('waiting', 'failed', 'cancelled') AND payout_txid IS NULL AND updated_at < now() - interval '60 days'`);
    const open = await query<Row>(`SELECT * FROM treasury_orders WHERE status IN ('waiting', 'paying', 'due') ORDER BY created_at DESC LIMIT 60`);
    for (let i = 0; i < open.length; i += 4) await Promise.all(open.slice(i, i + 4).map((o) => refresh(o).catch(() => null)));
    const rows = await query<Row>(`SELECT * FROM treasury_orders ORDER BY (status = 'due') DESC, created_at DESC LIMIT 200`);
    const due = rows.filter((o) => o.status === 'due');
    return {
      desk: { name: desk.name, intake: `${desk.intake.ticker}:${desk.intake.network}`, address: desk.address, rate: desk.rate, hours: desk.hours },
      /** What has to go out now, in boosts. */
      due: { orders: due.length, boosts: due.reduce((sum, o) => sum + Number(o.owed ?? 0), 0) },
      orders: rows.map((o) => view(o)),
    };
  });

  /**
   * Marks an order as sent by naming the transaction. Orders are marked by themselves when a payment of
   * exactly what is owed confirms; this is for a payment of another amount, or one made in parts.
   */
  app.post('/api/v1/treasury/desk/orders/:id/sent', guarded, async (req) => {
    operator(req);
    const { id } = req.params as { id: string };
    const txid = String((req.body as { txid?: unknown } | null)?.txid ?? '').trim().toLowerCase();
    if (!ORDER_ID.test(id)) throw badRequest('That is not an order id.');
    if (!RE_HASH.test(txid)) throw badRequest('That is not a transaction id (64 hex characters).');
    const o = await load(id);
    if (!o) throw notFound('Order');
    if (o.status === 'sent') throw badRequest('That order is already marked as sent.');
    const out = await one<{ vout: number }>(
      `SELECT out.vout FROM outputs out WHERE out.txid = $1 AND out.address = $2
          AND NOT EXISTS (SELECT 1 FROM treasury_orders t WHERE t.payout_txid = out.txid AND t.payout_vout = out.vout)
        ORDER BY out.vout LIMIT 1`,
      [txid, o.address],
    );
    if (!out) throw badRequest('That transaction is not in a block yet, pays nothing to this order\'s address, or is already counted for another order.');
    const row = await paid(id, txid, out.vout, ['waiting', 'paying', 'due', 'failed', 'cancelled']);
    if (!row) throw badRequest('That order changed in the meantime. Load the list again.');
    return view(row);
  });

  /** Takes an order off the list of what is owed, with a line saying why. Not for orders already sent. */
  app.post('/api/v1/treasury/desk/orders/:id/cancel', guarded, async (req) => {
    operator(req);
    const { id } = req.params as { id: string };
    if (!ORDER_ID.test(id)) throw badRequest('That is not an order id.');
    const note = await shown(() => parseNote((req.body as { note?: unknown } | null)?.note));
    const row = await one<Row>(`UPDATE treasury_orders SET status = 'cancelled', note = $2, updated_at = now() WHERE id = $1 AND status <> 'sent' RETURNING *`, [id, note]);
    if (!row) throw badRequest('There is no such order, or it was already sent.');
    return view(row);
  });
}
