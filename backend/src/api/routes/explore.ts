/**
 * Discovery endpoints: the live news feed (Google News RSS style inscriptions
 * and on-chain messages, confirmed and unconfirmed), facets for tag-like
 * filters, related inscriptions, and transaction broadcast for the inscribe tool.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { query, one } from '../../db/index.js';
import { rpc } from '../../lib/rpc.js';
import { cleanText, decodeMessage, type DerivedMetadata } from '../../lib/derived.js';
import { escapeLike } from '../filters.js';
import type { Json } from '../../lib/cbor.js';
import { satInfo } from '../../indexer/sat.js';
import { chainName, notFound, badRequest, intParam, indexedTip, RE_INT, type ApiContext } from '../context.js';
import { buildFilters, orderBy, basicCharms, type FilterQuery } from '../filters.js';
import { CARD_COLUMNS, cards, findInscription } from './inscriptions.js';

type Obj = { [k: string]: Json };
const isObj = (v: Json | undefined): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** A longer text (summaries, notes) with control characters removed. */
function longText(v: Json | undefined, max = 2000): string | null {
  if (typeof v !== 'string') return cleanText(v);
  const s = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, '').trim();
  return s ? s.slice(0, max) : null;
}

function safeUrl(v: Json | undefined): string | null {
  const s = cleanText(v);
  return s && /^https?:\/\//i.test(s) ? s : null;
}

export interface NewsEvent {
  title: string | null;
  category: string | null;
  location: string | null;
  summary: string | null;
  date: string | null;
  link: string | null;
  image: string | null;
}

/** The events of a news inscription's metadata, cleaned for display. */
export function newsEvents(meta: Json | null): NewsEvent[] {
  if (!isObj(meta)) return [];
  const list = meta.events ?? meta.items ?? meta.articles;
  if (!Array.isArray(list)) return [];
  return list.filter(isObj).slice(0, 100).map((e) => ({
    title: cleanText(e.title ?? e.headline),
    category: cleanText(e.category),
    location: cleanText(e.location),
    summary: longText(e.summary ?? e.description),
    date: cleanText(e.date ?? e.time),
    link: safeUrl(e.link ?? e.url ?? e.source),
    image: safeUrl(e.image ?? e.image_url),
  }));
}

function newsItem(r: any, chain: Parameters<typeof basicCharms>[1]) {
  const meta = (r.meta_json ?? null) as Json | null;
  return {
    id: r.id,
    number: r.number,
    ordNumber: r.ord_number === null || r.ord_number === undefined ? null : Number(r.ord_number),
    confirmed: true,
    title: r.title,
    date: r.event_date,
    timezone: isObj(meta) ? cleanText(meta.timezone) : null,
    notes: isObj(meta) ? longText(meta.notes) : null,
    events: newsEvents(meta),
    categories: r.categories ?? [],
    locations: r.locations ?? [],
    metaprotocol: r.metaprotocol,
    contentType: r.content_type,
    contentLength: r.content_length,
    kind: r.content_kind,
    genesis: { txid: r.genesis_txid, height: r.genesis_height, time: Number(r.genesis_time), fee: Number(r.genesis_fee) },
    address: r.address,
    outputValue: r.output_value === null ? null : Number(r.output_value),
    charms: basicCharms(r, chain),
  };
}

function pendingNewsItem(p: { id: string; txid: string; contentType: string | null; contentLength: number; metaprotocol: string | null; derived: DerivedMetadata; address: string | null; time: number }) {
  const meta = p.derived.json;
  return {
    id: p.id,
    number: null,
    ordNumber: null,
    confirmed: false,
    title: p.derived.title,
    date: p.derived.date,
    timezone: isObj(meta) ? cleanText(meta.timezone) : null,
    notes: isObj(meta) ? longText(meta.notes) : null,
    events: newsEvents(meta),
    categories: p.derived.categories,
    locations: p.derived.locations,
    metaprotocol: p.metaprotocol,
    contentType: p.contentType,
    contentLength: p.contentLength,
    kind: null,
    genesis: { txid: p.txid, height: null, time: p.time, fee: null },
    address: p.address,
    outputValue: null,
    charms: [],
  };
}

const NEWS_COLUMNS = `id, number, ord_number, title, event_date::text AS event_date, meta_json, categories, locations, metaprotocol,
  content_type, content_length, content_kind, genesis_txid, genesis_height, genesis_time, genesis_fee, address, output_value,
  curse, reinscription, lost`;

const FACETS: Record<string, { sql: string; array: boolean }> = {
  category: { sql: 'categories', array: true },
  location: { sql: 'locations', array: true },
  tag: { sql: 'tags', array: true },
  metaprotocol: { sql: 'metaprotocol', array: false },
  contentType: { sql: "lower(split_part(content_type, ';', 1))", array: false },
  title: { sql: 'title', array: false },
  date: { sql: 'event_date::text', array: false },
};

export default async function exploreRoutes(app: FastifyInstance, ctx: ApiContext) {
  /** News inscriptions, newest first, with unconfirmed ones on top of the first page. */
  app.get('/api/v1/news', async (req) => {
    const q = req.query as FilterQuery;
    const limit = intParam(q.limit, 20, 1, 100);
    const page = intParam(q.page, 0);
    const chain = await chainName();
    const f = buildFilters({ ...q, news: '1' }, chain);
    const whereSql = 'WHERE ' + f.where.join(' AND ');
    const rows = await query(
      `SELECT ${NEWS_COLUMNS} FROM inscriptions ${whereSql}
        ORDER BY ${orderBy(q)} LIMIT $${f.params.length + 1} OFFSET $${f.params.length + 2}`,
      [...f.params, limit, page * limit],
    );
    const total = await one<{ n: number }>(`SELECT count(*)::int AS n FROM inscriptions ${whereSql}`, f.params);

    // Unconfirmed news inscriptions, filtered the same way where that can be done in memory.
    let pending: ReturnType<typeof pendingNewsItem>[] = [];
    if (page === 0 && q.pending !== '0') {
      const want = (key: string) => (Array.isArray(q[key]) ? (q[key] as string[]) : q[key] ? [q[key] as string] : []);
      const cats = want('category');
      const locs = want('location');
      const text = typeof q.q === 'string' ? q.q.toLowerCase() : '';
      pending = ctx.mempool.feed().inscriptions
        .filter((p) => p.derived.isNews)
        .filter((p) => cats.every((c) => p.derived.categories.includes(c)))
        .filter((p) => locs.every((l) => p.derived.locations.includes(l)))
        .filter((p) => !text || JSON.stringify(p.derived.json ?? '').toLowerCase().includes(text) || (p.metaprotocol ?? '').toLowerCase().includes(text))
        .slice(0, 20)
        .map(pendingNewsItem);
    }
    return { total: total?.n ?? 0, page, limit, filters: f.applied, pending, items: rows.map((r) => newsItem(r, chain)) };
  });

  /**
   * On-chain messages (short notes carried in a data output), with unconfirmed ones first. Witness commitments (one in every
   * coinbase) and runestones (see /runestones) are left out; the condition matches the
   * outputs_messages index.
   */
  const listMessages = async (req: FastifyRequest) => {
    const q = req.query as { page?: string; limit?: string; q?: string; pending?: string };
    const limit = intParam(q.limit, 25, 1, 100);
    const page = intParam(q.page, 0);
    const where = ["o.script_type = 'nulldata'", "o.script_hex NOT LIKE '6a24aa21a9ed%'", "o.script_hex NOT LIKE '6a5d%'"];
    const params: unknown[] = [];
    const text = typeof q.q === 'string' ? q.q.trim().slice(0, 80) : '';
    if (text) {
      params.push(Buffer.from(text, 'utf8').toString('hex'));
      where.push(`position($${params.length} in o.script_hex) > 0`);
    }
    const rows = await query(
      `SELECT o.txid, o.vout, o.block_height, o.value, o.script_hex, b.time
         FROM outputs o JOIN blocks b ON b.height = o.block_height
        WHERE ${where.join(' AND ')}
        ORDER BY o.block_height DESC, o.txid, o.vout LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, page * limit],
    );
    const total = await one<{ n: number }>(`SELECT count(*)::int AS n FROM outputs o WHERE ${where.join(' AND ')}`, params);
    const pending = page === 0 && q.pending !== '0'
      ? ctx.mempool.feed().messages
          .filter((o) => !text || o.scriptHex.includes(Buffer.from(text, 'utf8').toString('hex')))
          .slice(0, 25)
          .map((o) => ({ txid: o.txid, vout: o.vout, height: null, time: o.time, value: o.value, confirmed: false, scriptHex: o.scriptHex, ...decodeMessage(o.scriptHex) }))
      : [];
    return {
      total: total?.n ?? 0,
      page,
      limit,
      pending,
      items: rows.map((r) => ({
        txid: r.txid, vout: r.vout, height: r.block_height, time: Number(r.time), value: Number(r.value), confirmed: true,
        scriptHex: r.script_hex, ...decodeMessage(r.script_hex),
      })),
    };
  };
  app.get('/api/v1/messages', listMessages);
  // Earlier name of the same list, kept so existing clients keep working. Not documented.
  app.get('/api/v1/opreturns', listMessages);

  /** Distinct values of a field with counts, under the same filters (for tag clouds and autocomplete). */
  app.get('/api/v1/facets/:field', async (req) => {
    const { field } = req.params as { field: string };
    const facet = FACETS[field];
    if (!facet) throw badRequest(`field must be one of ${Object.keys(FACETS).join(', ')}`);
    const q = req.query as FilterQuery;
    const limit = intParam(q.limit, 30, 1, 200);
    const chain = await chainName();
    const f = buildFilters(q, chain);
    const prefix = typeof q.prefix === 'string' ? q.prefix.trim().slice(0, 100) : '';
    const valueSql = facet.array ? 'v' : facet.sql;
    const from = facet.array ? `inscriptions, unnest(${facet.sql}) AS v` : 'inscriptions';
    const where = [...f.where, `${valueSql} IS NOT NULL`];
    const params = [...f.params];
    if (prefix) {
      params.push(`${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      where.push(`${valueSql} ILIKE $${params.length}`);
    }
    const rows = await query<{ value: string; count: number }>(
      `SELECT ${valueSql} AS value, count(*)::int AS count FROM ${from}
        WHERE ${where.join(' AND ')}
        GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT $${params.length + 1}`,
      [...params, limit],
    );
    return { field, filters: f.applied, values: rows };
  });

  /** Inscriptions related to one: same metaprotocol, category, owner, parent, delegate and transaction. */
  app.get('/api/v1/inscription/:id/related', async (req) => {
    const { id } = req.params as { id: string };
    const r = await findInscription(id);
    if (!r) throw notFound('Inscription');
    const chain = await chainName();
    const pick = async (where: string, params: unknown[], limit = 12) => {
      const rows = await query(`SELECT ${CARD_COLUMNS} FROM inscriptions WHERE ${where} AND id <> $1 ORDER BY number DESC LIMIT ${limit}`, [r.id, ...params]);
      const n = await one<{ n: number }>(`SELECT count(*)::int AS n FROM inscriptions WHERE ${where} AND id <> $1`, [r.id, ...params]);
      return { total: n?.n ?? 0, inscriptions: cards(rows, chain) };
    };
    const firstCategory = (r.categories ?? [])[0] as string | undefined;
    const neighbours = async (where: string, params: unknown[]) => {
      const prev = await one<{ id: string; number: number }>(`SELECT id, number FROM inscriptions WHERE ${where} AND number < $1 ORDER BY number DESC LIMIT 1`, [r.number, ...params]);
      const next = await one<{ id: string; number: number }>(`SELECT id, number FROM inscriptions WHERE ${where} AND number > $1 ORDER BY number ASC LIMIT 1`, [r.number, ...params]);
      return { previous: prev, next };
    };
    // "Today's Events – December 14, 2026 | GlobalBoost Ordinal" belongs to the "GlobalBoost Ordinal" family.
    const mp = r.metaprotocol as string | null;
    const family = mp && mp.includes('|') ? mp.slice(mp.lastIndexOf('|') + 1).trim() : null;
    return {
      id: r.id,
      sameMetaprotocol: r.metaprotocol ? await pick('metaprotocol = $2', [r.metaprotocol]) : null,
      sameFamily: family && family.length >= 3
        ? { family, ...(await pick("metaprotocol ILIKE $2 AND metaprotocol <> $3", [`%${escapeLike(family)}%`, mp])) }
        : null,
      sameCategory: firstCategory ? { category: firstCategory, ...(await pick('categories @> ARRAY[$2]::text[]', [firstCategory])) } : null,
      sameOwner: r.address ? await pick('address = $2', [r.address]) : null,
      siblings: r.parents.length ? await pick('parents && $2::text[]', [r.parents]) : null,
      delegatedBy: await pick('delegate = $2', [r.id]),
      sameTransaction: await pick('genesis_txid = $2', [r.genesis_txid]),
      news: r.is_news ? await neighbours('is_news', []) : null,
      metaprotocolNeighbours: r.metaprotocol ? await neighbours('metaprotocol = $2', [r.metaprotocol]) : null,
    };
  });

  /** ord's name for the smallest unit is "sat"; GlobalBoost says "boost". Both paths work. */
  app.get('/api/v1/boost/:boost', async (req) => {
    const { boost } = req.params as { boost: string };
    if (!RE_INT.test(boost)) throw badRequest('Boost must be a whole number');
    const info = await satInfo(Number(boost), await chainName());
    if (!info) throw notFound('Boost (it has not been mined yet)');
    const inscriptions = await query('SELECT id, number FROM inscriptions WHERE sat = $1 ORDER BY number', [Number(boost)]);
    // Same body as /api/v1/sat/:sat (ord's field names), so clients can use either path.
    return { ...info, inscriptions };
  });

  /** Unspent outputs of an address including unconfirmed ones (used by the inscribe tool to see a commit get funded). */
  app.get('/api/v1/address/:address/utxo/pending', async (req) => {
    const { address } = req.params as { address: string };
    if (!/^[a-zA-Z0-9]{20,100}$/.test(address)) throw badRequest('Not an address');
    const a = /^(gb|gbrt|tb)1/i.test(address) ? address.toLowerCase() : address;
    const tip = await indexedTip();
    const confirmed = await query<{ txid: string; vout: number; value: string; block_height: number }>(
      'SELECT txid, vout, value, block_height FROM outputs WHERE address = $1 AND spent_txid IS NULL ORDER BY block_height DESC LIMIT 100',
      [a],
    );
    return {
      address: a,
      utxos: [
        ...ctx.mempool.utxosFor(a).map((u) => ({ txid: u.txid, vout: u.vout, value: u.value, confirmations: 0 })),
        ...confirmed
          .filter((u) => !ctx.mempool.isSpentInMempool(u.txid, u.vout))
          .map((u) => ({ txid: u.txid, vout: u.vout, value: Number(u.value), confirmations: tip ? tip.height - u.block_height + 1 : 1 })),
      ],
    };
  });

  /**
   * Broadcasts a signed transaction (the inscribe tool's reveal). The node checks
   * it like any other; its default maximum fee rate guards against absurd fees.
   */
  app.post(
    '/api/v1/tx',
    {
      bodyLimit: 2 * 1024 * 1024,
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    },
    async (req) => {
      const body = req.body as { hex?: unknown } | string | undefined;
      const hex = typeof body === 'string' ? body.trim() : typeof body?.hex === 'string' ? body.hex.trim() : '';
      if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) throw badRequest('Send the signed transaction as hex: {"hex": "0200..."}');
      if (hex.length > 2 * 1024 * 1024) throw badRequest('Transaction too large');
      const txid = await rpc.call<string>('sendrawtransaction', hex);
      return { txid };
    },
  );
}
