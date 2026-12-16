import type { FastifyInstance } from 'fastify';
import { query, one } from '../../db/index.js';
import { rpc } from '../../lib/rpc.js';
import { txSummaries } from '../summaries.js';
import { indexedTip, badRequest, intParam, type ApiContext } from '../context.js';

const RE_PUBKEY = /^(02|03)[0-9a-fA-F]{64}$|^04[0-9a-fA-F]{128}$/;

/** Friendly name for an address/script type, matching what the wallet calls it. */
export function addressKind(type: string | null): string {
  switch (type) {
    case 'pubkeyhash': return 'Legacy (P2PKH)';
    case 'scripthash': return 'P2SH (incl. P2SH-SegWit)';
    case 'witness_v0_keyhash': return 'SegWit (P2WPKH)';
    case 'witness_v0_scripthash': return 'SegWit (P2WSH)';
    case 'witness_v1_taproot': return 'Taproot (P2TR)';
    case 'pubkey': return 'Public key (P2PK)';
    case 'multisig': return 'Bare multisig';
    case 'witness_unknown': return 'Future SegWit version';
    default: return type ?? 'Unknown';
  }
}

/** Validates an address with the node (so every format GlobalBoost Core accepts works here). */
export async function validateAddress(address: string): Promise<{ valid: boolean; type: string | null; scriptPubKey: string | null }> {
  if (RE_PUBKEY.test(address)) return { valid: true, type: 'pubkey', scriptPubKey: null };
  if (address.length < 14 || address.length > 100 || !/^[0-9A-Za-z]+$/.test(address)) return { valid: false, type: null, scriptPubKey: null };
  const v = await rpc.call<{ isvalid: boolean; scriptPubKey?: string; isscript?: boolean; iswitness?: boolean; witness_version?: number; witness_program?: string }>('validateaddress', address);
  if (!v.isvalid) return { valid: false, type: null, scriptPubKey: null };
  let type: string;
  if (v.iswitness) {
    if (v.witness_version === 0) type = v.witness_program?.length === 40 ? 'witness_v0_keyhash' : 'witness_v0_scripthash';
    else if (v.witness_version === 1 && v.witness_program?.length === 64) type = 'witness_v1_taproot';
    else type = 'witness_unknown';
  } else type = v.isscript ? 'scripthash' : 'pubkeyhash';
  return { valid: true, type, scriptPubKey: v.scriptPubKey ?? null };
}

export default async function addressRoutes(app: FastifyInstance, ctx: ApiContext) {
  const resolve = async (raw: string) => {
    // Bech32 addresses are case-insensitive; store and look them up in lower case.
    const address = /^(gb|tgb|gbrt|tb|bcrt|gbt)1/i.test(raw) ? raw.toLowerCase() : raw;
    const row = await one('SELECT * FROM addresses WHERE address = $1', [address]);
    if (row) return { address, row, type: row.script_type as string };
    const v = await validateAddress(address);
    if (!v.valid) throw badRequest('Not a valid GlobalBoost address');
    return { address, row: null, type: v.type };
  };

  app.get('/api/v1/address/:address', async (req) => {
    const { address: raw } = req.params as { address: string };
    const { address, row, type } = await resolve(raw);
    const utxo = await one<{ n: number }>('SELECT count(*)::int AS n FROM outputs WHERE address = $1 AND spent_txid IS NULL', [address]);
    const insc = await one<{ n: number }>('SELECT count(*)::int AS n FROM inscriptions WHERE address = $1 AND NOT lost', [address]);
    const pending = ctx.mempool.forAddress(address);
    return {
      address,
      type,
      typeName: addressKind(type),
      received: row?.received ?? 0,
      sent: row?.sent ?? 0,
      balance: row ? row.received - row.sent : 0,
      txCount: row?.tx_count ?? 0,
      firstHeight: row?.first_height ?? null,
      lastHeight: row?.last_height ?? null,
      utxoCount: utxo?.n ?? 0,
      inscriptionCount: insc?.n ?? 0,
      mempool: {
        txCount: pending.length,
        received: pending.reduce((a, p) => a + p.received, 0),
        sent: pending.reduce((a, p) => a + p.sent, 0),
      },
    };
  });

  app.get('/api/v1/address/:address/txs', async (req) => {
    const { address: raw } = req.params as { address: string };
    const q = req.query as { before?: string; limit?: string };
    const limit = intParam(q.limit, 25, 1, 100);
    const { address } = await resolve(raw);
    let rows;
    if (q.before) {
      const m = /^(\d+)-(\d+)$/.exec(q.before);
      if (!m) throw badRequest('before must look like <height>-<index>');
      rows = await query(
        `SELECT txid, block_height, block_index, received, sent FROM address_txs
          WHERE address = $1 AND (block_height, block_index) < ($2, $3)
          ORDER BY block_height DESC, block_index DESC LIMIT $4`,
        [address, Number(m[1]), Number(m[2]), limit],
      );
    } else {
      rows = await query(
        `SELECT txid, block_height, block_index, received, sent FROM address_txs
          WHERE address = $1 ORDER BY block_height DESC, block_index DESC LIMIT $2`,
        [address, limit],
      );
    }
    const summaries = await txSummaries(rows.map((r) => r.txid));
    const delta = new Map(rows.map((r) => [r.txid, r.received - r.sent]));
    const last = rows[rows.length - 1];
    return {
      mempool: q.before ? [] : ctx.mempool.forAddress(address),
      txs: summaries.map((s) => ({ ...s, delta: delta.get(s.txid) ?? 0 })),
      next: rows.length === limit && last ? `${last.block_height}-${last.block_index}` : null,
    };
  });

  app.get('/api/v1/address/:address/utxo', async (req) => {
    const { address: raw } = req.params as { address: string };
    const q = req.query as { page?: string; limit?: string };
    const limit = intParam(q.limit, 50, 1, 500);
    const page = intParam(q.page, 0);
    const { address } = await resolve(raw);
    const tip = await indexedTip();
    const rows = await query(
      `SELECT o.txid, o.vout, o.value, o.block_height, o.script_type, t.is_coinbase,
              COALESCE((SELECT json_agg(json_build_object('id', i.id, 'number', i.number, 'offset', i.location_offset, 'kind', i.content_kind) ORDER BY i.number)
                          FROM inscriptions i WHERE i.location_txid = o.txid AND i.location_vout = o.vout), '[]') AS inscriptions
         FROM outputs o JOIN txs t ON t.txid = o.txid
        WHERE o.address = $1 AND o.spent_txid IS NULL
        ORDER BY o.block_height DESC, o.txid, o.vout
        LIMIT $2 OFFSET $3`,
      [address, limit, page * limit],
    );
    const total = await one<{ n: number; v: number }>('SELECT count(*)::int AS n, COALESCE(sum(value), 0) AS v FROM outputs WHERE address = $1 AND spent_txid IS NULL', [address]);
    return {
      total: total?.n ?? 0,
      totalValue: total?.v ?? 0,
      page,
      limit,
      utxos: rows.map((r) => ({
        txid: r.txid,
        vout: r.vout,
        value: r.value,
        height: r.block_height,
        confirmations: tip ? tip.height - r.block_height + 1 : 0,
        coinbase: r.is_coinbase,
        // Coinbase outputs can be spent after 100 confirmations.
        mature: !r.is_coinbase || (tip ? tip.height - r.block_height + 1 >= 100 : false),
        inscriptions: r.inscriptions,
      })),
    };
  });

  app.get('/api/v1/address/:address/inscriptions', async (req) => {
    const { address: raw } = req.params as { address: string };
    const q = req.query as { page?: string; limit?: string };
    const limit = intParam(q.limit, 48, 1, 200);
    const page = intParam(q.page, 0);
    const { address } = await resolve(raw);
    const rows = await query(
      `SELECT id, number, content_type, content_kind, content_length, genesis_height, genesis_time, location_txid, location_vout, location_offset, output_value, brc20
         FROM inscriptions WHERE address = $1 AND NOT lost ORDER BY number DESC LIMIT $2 OFFSET $3`,
      [address, limit, page * limit],
    );
    return rows.map(inscriptionCard);
  });
}

export function inscriptionCard(r: any) {
  return {
    id: r.id,
    number: r.number,
    contentType: r.content_type,
    kind: r.content_kind,
    contentLength: r.content_length,
    genesisHeight: r.genesis_height,
    genesisTime: r.genesis_time,
    location: r.location_txid ? `${r.location_txid}:${r.location_vout}:${r.location_offset}` : null,
    outputValue: r.output_value ?? null,
    address: r.address ?? undefined,
    brc20: r.brc20 ?? null,
    // Present when the query selected them (lists, feeds and related inscriptions).
    ...(r.title !== undefined ? { title: r.title } : {}),
    ...(r.metaprotocol !== undefined ? { metaprotocol: r.metaprotocol } : {}),
    ...(r.ord_number !== undefined ? { ordNumber: r.ord_number === null ? null : Number(r.ord_number) } : {}),
    ...(r.is_news !== undefined ? { isNews: r.is_news } : {}),
  };
}
