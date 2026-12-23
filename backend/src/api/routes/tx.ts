import type { FastifyInstance } from 'fastify';
import { decodeMessage, messageAsm } from '../../lib/derived.js';
import { query, one } from '../../db/index.js';
import { rpc, toSats, RpcError, type RpcTx } from '../../lib/rpc.js';
import { scriptToAsm, tapscriptFromWitness, isScriptPathSpend } from '../../lib/script.js';
import { parseInscriptions, contentKind } from '../../lib/inscription.js';
import { decodeRunestone } from '../../lib/runes.js';
import { detectBrc20 } from '../../lib/brc20.js';
import { coinbaseTag, outputAddress } from '../../indexer/batch.js';
import { indexedTip, notFound, badRequest, RE_HASH, type ApiContext } from '../context.js';

interface Prev {
  value: number;
  address: string | null;
  type: string;
  scriptHex: string;
}

async function fetchTx(txid: string): Promise<{ tx: RpcTx; row: any | null; block: any | null }> {
  const row = await one('SELECT * FROM txs WHERE txid = $1', [txid]);
  const block = row ? await one('SELECT height, hash, time FROM blocks WHERE height = $1', [row.block_height]) : null;
  try {
    // With the block hash the node finds confirmed transactions even without -txindex.
    const tx = block
      ? await rpc.call<RpcTx>('getrawtransaction', txid, true, block.hash)
      : await rpc.call<RpcTx>('getrawtransaction', txid, true);
    return { tx, row, block };
  } catch (err) {
    if (err instanceof RpcError && (err.code === -5 || err.code === -8)) throw notFound('Transaction');
    throw err;
  }
}

async function prevouts(tx: RpcTx, ctx: ApiContext): Promise<Map<string, Prev>> {
  const ins = tx.vin.filter((v) => v.txid);
  const map = new Map<string, Prev>();
  if (ins.length === 0) return map;
  const rows = await query(
    `SELECT o.txid, o.vout, o.value, o.address, o.script_type, o.script_hex FROM outputs o
       JOIN unnest($1::text[], $2::int[]) AS w(txid, vout) ON o.txid = w.txid AND o.vout = w.vout`,
    [ins.map((v) => v.txid), ins.map((v) => v.vout)],
  );
  for (const r of rows) map.set(`${r.txid}:${r.vout}`, { value: r.value, address: r.address, type: r.script_type, scriptHex: r.script_hex });
  // Unconfirmed parents are not in the index yet; ask the node.
  const missing = [...new Set(ins.filter((v) => !map.has(`${v.txid}:${v.vout}`)).map((v) => v.txid!))];
  if (missing.length) {
    const parents = await rpc.batchSettled<RpcTx>(missing.map((id) => ['getrawtransaction', [id, true]]));
    for (const p of parents) {
      if (!p) continue;
      for (const o of p.vout) {
        map.set(`${p.txid}:${o.n}`, { value: toSats(o.value), address: outputAddress(o.scriptPubKey), type: o.scriptPubKey.type, scriptHex: o.scriptPubKey.hex });
      }
    }
  }
  void ctx;
  return map;
}

/** Explains what an input's witness is: key-path, script-path (with the script), P2WSH, P2WPKH. */
function describeWitness(witness: string[] | undefined, prevType: string | undefined) {
  if (!witness || witness.length === 0) return null;
  if (prevType === 'witness_v1_taproot') {
    if (isScriptPathSpend(witness)) {
      const script = tapscriptFromWitness(witness)!;
      return { kind: 'taproot-script-path', script: { hex: script.toString('hex'), asm: scriptToAsm(script) } };
    }
    return { kind: 'taproot-key-path', script: null };
  }
  if (prevType === 'witness_v0_scripthash') {
    const script = Buffer.from(witness[witness.length - 1], 'hex');
    return { kind: 'p2wsh', script: { hex: script.toString('hex'), asm: scriptToAsm(script) } };
  }
  if (prevType === 'witness_v0_keyhash') return { kind: 'p2wpkh', script: null };
  if (prevType === 'scripthash') return { kind: 'p2sh-segwit', script: null };
  return { kind: 'witness', script: null };
}

export default async function txRoutes(app: FastifyInstance, ctx: ApiContext) {
  app.get('/api/v1/tx/:txid', async (req) => {
    const { txid: raw } = req.params as { txid: string };
    if (!RE_HASH.test(raw)) throw badRequest('Invalid transaction id');
    const txid = raw.toLowerCase();
    const { tx, row, block } = await fetchTx(txid);
    const tip = await indexedTip();
    const prev = await prevouts(tx, ctx);

    const isCoinbase = !!tx.vin[0]?.coinbase;
    const totalIn = isCoinbase ? 0 : tx.vin.reduce((a, v) => a + (prev.get(`${v.txid}:${v.vout}`)?.value ?? 0), 0);
    const outValues = tx.vout.map((o) => toSats(o.value));
    const totalOut = outValues.reduce((a, b) => a + b, 0);
    const missingPrevouts = !isCoinbase && tx.vin.some((v) => !prev.has(`${v.txid}:${v.vout}`));
    const fee = isCoinbase || missingPrevouts ? null : totalIn - totalOut;

    // Where each output went, and which inscriptions sit in it now.
    const spends = row
      ? await query('SELECT vout, spent_txid, spent_vin, spent_height FROM outputs WHERE txid = $1 AND spent_txid IS NOT NULL', [txid])
      : [];
    const spentBy = new Map(spends.map((s) => [s.vout, { txid: s.spent_txid, vin: s.spent_vin, height: s.spent_height }]));
    const here = await query('SELECT id, number, location_vout, location_offset, content_kind FROM inscriptions WHERE location_txid = $1 ORDER BY number', [txid]);
    const moved = await query(
      `SELECT DISTINCT t.inscription_id AS id, i.number FROM inscription_transfers t JOIN inscriptions i ON i.id = t.inscription_id
        WHERE t.txid = $1 AND i.genesis_txid <> $1 ORDER BY i.number`,
      [txid],
    );

    // Envelopes revealed in this transaction (parsed from the witness, so this works for unconfirmed transactions too).
    const parsed = parseInscriptions(tx.vin.map((v) => v.txinwitness));
    const indexed = parsed.length
      ? await query('SELECT id, number, address, location_txid, location_vout, lost FROM inscriptions WHERE genesis_txid = $1', [txid])
      : [];
    const indexedById = new Map(indexed.map((r) => [r.id, r]));
    const inscriptions = parsed.map((p, k) => {
      const id = `${txid}i${k}`;
      const r = indexedById.get(id);
      return {
        id,
        number: r?.number ?? null,
        input: p.input,
        contentType: p.contentType,
        contentEncoding: p.contentEncoding,
        contentLength: p.body?.length ?? 0,
        kind: contentKind(p.contentType),
        pointer: p.pointer !== null ? p.pointer.toString() : null,
        parents: p.parents,
        delegate: p.delegate,
        metaprotocol: p.metaprotocol,
        hasMetadata: !!p.metadata,
        brc20: p.contentEncoding ? null : detectBrc20(p.contentType, p.body),
        flags: p.flags,
        // Text bodies are small enough to show inline on the transaction page.
        textPreview: contentKind(p.contentType) === 'text' || contentKind(p.contentType) === 'json'
          ? (p.body ?? Buffer.alloc(0)).subarray(0, 2048).toString('utf8')
          : null,
        confirmed: !!r,
      };
    });

    const runestone = decodeRunestone(tx.vout.map((o) => o.scriptPubKey.hex));

    return {
      txid,
      hash: tx.hash,
      version: tx.version,
      locktime: tx.locktime,
      size: tx.size,
      vsize: tx.vsize,
      weight: tx.weight,
      fee,
      feeRate: fee !== null ? fee / tx.vsize : null,
      totalIn,
      totalOut,
      isCoinbase,
      rbf: tx.vin.some((v) => v.sequence < 0xfffffffe),
      status: block
        ? { confirmed: true, blockHeight: block.height, blockHash: block.hash, blockTime: block.time, blockIndex: row.block_index, confirmations: tip ? tip.height - block.height + 1 : 1 }
        : { confirmed: false, firstSeen: ctx.mempool.entries.get(txid)?.time ?? null },
      vin: tx.vin.map((v, i) => {
        if (v.coinbase) return { isCoinbase: true, coinbase: v.coinbase, coinbaseTag: coinbaseTag(v.coinbase), sequence: v.sequence, witness: v.txinwitness ?? [] };
        const p = prev.get(`${v.txid}:${v.vout}`);
        return {
          isCoinbase: false,
          index: i,
          txid: v.txid,
          vout: v.vout,
          prevout: p ? { value: p.value, address: p.address, type: p.type, scriptHex: p.scriptHex, asm: scriptToAsm(Buffer.from(p.scriptHex, 'hex')) } : null,
          scriptSig: v.scriptSig ?? null,
          witness: v.txinwitness ?? [],
          witnessInfo: describeWitness(v.txinwitness, p?.type),
          sequence: v.sequence,
          inscriptions: inscriptions.filter((x) => x.input === i).map((x) => x.id),
        };
      }),
      vout: tx.vout.map((o, n) => ({
        n,
        value: outValues[n],
        address: outputAddress(o.scriptPubKey),
        type: o.scriptPubKey.type,
        scriptHex: o.scriptPubKey.hex,
        // Data outputs are described by what they carry (see "message") instead of the node's disassembly.
        asm: o.scriptPubKey.type === 'nulldata' ? messageAsm(o.scriptPubKey.hex) : o.scriptPubKey.asm,
        message: o.scriptPubKey.type === 'nulldata' ? decodeMessage(o.scriptPubKey.hex) : null,
        spent: spentBy.get(n) ?? (ctx.mempool.spenderOf(txid, n) ? { txid: ctx.mempool.spenderOf(txid, n), vin: null, height: null } : null),
        inscriptions: here.filter((h) => h.location_vout === n).map((h) => ({ id: h.id, number: h.number, offset: h.location_offset, kind: h.content_kind })),
      })),
      inscriptions,
      inscriptionsMoved: moved,
      runestone,
      flags: row?.flags ?? null,
    };
  });

  app.get('/api/v1/tx/:txid/hex', async (req, reply) => {
    const { txid } = req.params as { txid: string };
    if (!RE_HASH.test(txid)) throw badRequest('Invalid transaction id');
    const { tx } = await fetchTx(txid.toLowerCase());
    reply.type('text/plain');
    return tx.hex;
  });

  app.get('/api/v1/tx/:txid/outspends', async (req) => {
    const { txid } = req.params as { txid: string };
    if (!RE_HASH.test(txid)) throw badRequest('Invalid transaction id');
    const rows = await query('SELECT vout, spent_txid, spent_vin, spent_height FROM outputs WHERE txid = $1 ORDER BY vout', [txid.toLowerCase()]);
    if (rows.length === 0) throw notFound('Confirmed transaction');
    return rows.map((r) => (r.spent_txid ? { spent: true, txid: r.spent_txid, vin: r.spent_vin, height: r.spent_height } : { spent: false }));
  });
}
