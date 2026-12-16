import type { FastifyInstance } from 'fastify';
import { one } from '../../db/index.js';
import { rpc } from '../../lib/rpc.js';
import { validateAddress } from './address.js';
import { indexedTip, badRequest, RE_HASH, RE_INSCRIPTION_ID, type ApiContext } from '../context.js';

export type SearchResult =
  | { type: 'block'; id: string }
  | { type: 'tx'; id: string }
  | { type: 'address'; id: string }
  | { type: 'inscription'; id: string }
  | { type: 'sat'; id: string }
  | { type: 'rune'; id: string }
  | { type: 'explore'; id: string }
  | { type: 'none'; id: string };

export async function search(raw: string, ctx: ApiContext): Promise<SearchResult> {
  const q = raw.trim();
  if (!q) throw badRequest('Empty search');

  if (RE_INSCRIPTION_ID.test(q)) return { type: 'inscription', id: q.toLowerCase() };

  if (RE_HASH.test(q)) {
    const h = q.toLowerCase();
    if (await one('SELECT 1 FROM blocks WHERE hash = $1', [h])) return { type: 'block', id: h };
    if (await one('SELECT 1 FROM txs WHERE txid = $1', [h])) return { type: 'tx', id: h };
    if (ctx.mempool.entries.has(h)) return { type: 'tx', id: h };
    try {
      await rpc.call('getblockheader', h);
      return { type: 'block', id: h };
    } catch {
      /* not a block */
    }
    try {
      await rpc.call('getrawtransaction', h, false);
      return { type: 'tx', id: h };
    } catch {
      return { type: 'none', id: q };
    }
  }

  // "#123" or "inscription 123" is this explorer's inscription number. Negative numbers
  // ("-611", "#-611") and "ord 611" are ord-globalboost's numbers.
  const ordNum = /^(?:ord\s*[:#]?\s*(-?\d+)|#?\s*(-\d+))$/i.exec(q);
  if (ordNum) {
    const r = await one<{ id: string }>('SELECT id FROM inscriptions WHERE ord_number = $1', [Number(ordNum[1] ?? ordNum[2])]);
    return r ? { type: 'inscription', id: r.id } : { type: 'none', id: q };
  }
  const num = /^(?:#|inscription\s*#?)(\d+)$/i.exec(q);
  if (num) {
    const r = await one<{ id: string }>('SELECT id FROM inscriptions WHERE number = $1', [Number(num[1])]);
    return r ? { type: 'inscription', id: r.id } : { type: 'none', id: q };
  }

  if (/^\d+$/.test(q)) {
    const n = Number(q);
    const tip = await indexedTip();
    if (tip && n <= tip.height) return { type: 'block', id: String(n) };
    return { type: 'sat', id: q };
  }

  // Sat in decimal notation (height.offset).
  const dec = /^(\d+)\.(\d+)$/.exec(q);
  if (dec) {
    const b = await one<{ first_sat: number; subsidy: number }>('SELECT first_sat, subsidy FROM blocks WHERE height = $1', [Number(dec[1])]);
    if (b && Number(dec[2]) < b.subsidy) return { type: 'sat', id: String(b.first_sat + Number(dec[2])) };
  }

  const v = await validateAddress(q);
  if (v.valid) return { type: 'address', id: /^(gb|gbrt|tb)1/i.test(q) ? q.toLowerCase() : q };

  // Rune names: letters and spacers.
  if (/^[A-Za-z•.]+$/.test(q)) {
    const rune = q.toUpperCase().replace(/[•.]/g, '');
    const r = await one('SELECT 1 FROM runestones WHERE rune = $1', [rune]);
    if (r) return { type: 'rune', id: rune };
  }

  // Anything else is a text search across titles, metaprotocols and metadata.
  if (q.length >= 2) return { type: 'explore', id: q };
  return { type: 'none', id: q };
}

export default async function searchRoutes(app: FastifyInstance, ctx: ApiContext) {
  app.get('/api/v1/search', async (req) => {
    const q = String((req.query as { q?: string }).q ?? '').slice(0, 200);
    return search(q, ctx);
  });
}
