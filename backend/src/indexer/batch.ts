/**
 * Turns a run of consecutive blocks (verbosity-2 JSON from globalboostd) into
 * database rows: blocks, transactions, outputs and spends, address balances,
 * inscriptions (new and moved), and runestones. Everything for one batch is
 * written in a single database transaction.
 */
import { deriveMetadata } from '../lib/derived.js';
import { derivedValues } from './derive.js';
import type pg from 'pg';
import { config } from '../config.js';
import { bulkInsert } from '../db/bulk.js';
import { setMeta } from '../db/index.js';
import { blockSubsidy, type ChainName } from '../lib/chain.js';
import { parseInscriptions, witnessMayHaveEnvelope, contentKind, type ParsedInscription } from '../lib/inscription.js';
import { decodeRunestone } from '../lib/runes.js';
import { detectBrc20 } from '../lib/brc20.js';
import { runeName } from '../lib/runes.js';
import { leUint } from '../lib/script.js';
import { toSats, type RpcBlock, type RpcTx } from '../lib/rpc.js';

export const TX_FLAG = {
  INSCRIPTION: 1,
  RUNESTONE: 2,
  OP_RETURN: 4,
  SEGWIT: 8,
  TAPROOT: 16,
  RBF: 32,
} as const;

interface OutputRow {
  txid: string;
  vout: number;
  blockHeight: number;
  value: number;
  scriptType: string;
  address: string | null;
  scriptHex: string;
  spentTxid: string | null;
  spentVin: number | null;
  spentHeight: number | null;
}

interface Prevout {
  value: number;
  address: string | null;
  scriptType: string;
}

interface Located {
  id: string;
  offset: number;
}

interface NewInscription {
  id: string;
  number: number;
  genesisTxid: string;
  genesisHeight: number;
  genesisIndex: number;
  genesisTime: number;
  genesisFee: number;
  parsed: ParsedInscription;
}

interface Move {
  id: string;
  txid: string | null;
  vout: number | null;
  offset: number | null;
  height: number;
  index: number;
  address: string | null;
  value: number | null;
  lost: boolean;
  isNew: boolean;
}

const key = (txid: string, vout: number) => `${txid}:${vout}`;

/** Address identifier for an output: the node's address, or the public key for bare P2PK. */
export function outputAddress(spk: { type: string; address?: string; hex: string }): string | null {
  if (spk.address) return spk.address;
  if (spk.type === 'pubkey') {
    // <push pubkey> OP_CHECKSIG
    const len = parseInt(spk.hex.slice(0, 2), 16);
    return spk.hex.slice(2, 2 + len * 2);
  }
  return null;
}

export function coinbaseTag(hex: string): string {
  const bytes = Buffer.from(hex, 'hex');
  let out = '';
  let run = '';
  for (const b of bytes) {
    if (b >= 0x20 && b < 0x7f) run += String.fromCharCode(b);
    else {
      if (run.length >= 3) out += (out ? ' ' : '') + run;
      run = '';
    }
  }
  if (run.length >= 3) out += (out ? ' ' : '') + run;
  return out.slice(0, 120);
}

export class BatchWriter {
  private blocks: unknown[][] = [];
  private txs: unknown[][] = [];
  private newOutputs = new Map<string, OutputRow>();
  private spends: [string, number, string, number, number][] = [];
  private addressTxs: unknown[][] = [];
  private addressAgg = new Map<string, { type: string; received: number; sent: number; txs: number; first: number; last: number }>();
  private newInscriptions: NewInscription[] = [];
  private moves: Move[] = [];
  private runestones: unknown[][] = [];
  /** Current location of inscriptions sitting in outputs touched by this batch. */
  private insLoc = new Map<string, Located[]>();
  /** Final location of each inscription that moved in this batch. */
  private finalLoc = new Map<string, Move>();

  constructor(
    private client: pg.PoolClient,
    private chain: ChainName,
    private firstSat: number,
    private nextNumber: number,
  ) {}

  /** Loads previous outputs and inscription locations needed by the batch. */
  async prepare(blocks: RpcBlock[]): Promise<Map<string, Prevout>> {
    const created = new Set<string>();
    const wantTx: string[] = [];
    const wantVout: number[] = [];
    for (const b of blocks) {
      for (const tx of b.tx) {
        for (const vin of tx.vin) {
          if (vin.coinbase || !vin.txid) continue;
          const k = key(vin.txid, vin.vout!);
          if (!created.has(k)) {
            wantTx.push(vin.txid);
            wantVout.push(vin.vout!);
          }
        }
        tx.vout.forEach((o) => created.add(key(tx.txid, o.n)));
      }
    }
    const prevouts = new Map<string, Prevout>();
    if (wantTx.length) {
      const res = await this.client.query(
        `SELECT o.txid, o.vout, o.value, o.address, o.script_type
           FROM outputs o
           JOIN unnest($1::text[], $2::int[]) AS w(txid, vout) ON o.txid = w.txid AND o.vout = w.vout`,
        [wantTx, wantVout],
      );
      for (const r of res.rows) prevouts.set(key(r.txid, r.vout), { value: r.value, address: r.address, scriptType: r.script_type });
      const ins = await this.client.query(
        `SELECT i.id, i.location_txid, i.location_vout, i.location_offset
           FROM inscriptions i
           JOIN unnest($1::text[], $2::int[]) AS w(txid, vout) ON i.location_txid = w.txid AND i.location_vout = w.vout
          ORDER BY i.number`,
        [wantTx, wantVout],
      );
      for (const r of ins.rows) {
        const k = key(r.location_txid, r.location_vout);
        const list = this.insLoc.get(k) ?? [];
        list.push({ id: r.id, offset: r.location_offset });
        this.insLoc.set(k, list);
      }
    }
    return prevouts;
  }

  addBlock(block: RpcBlock, prevouts: Map<string, Prevout>): void {
    const height = block.height;
    const subsidy = blockSubsidy(height, this.chain);
    const scanInscriptions = height >= config.indexer.inscriptionStartHeight;
    let fees = 0;
    let totalOut = 0;
    let inscriptionCount = 0;
    let runestoneCount = 0;
    const feeRates: number[] = [];
    /** Inscriptions paid as fees, waiting for the coinbase: offset within the coinbase's sats. */
    const toCoinbase: { id: string; offset: number; isNew: boolean }[] = [];

    const lookup = (txid: string, vout: number): Prevout => {
      const k = key(txid, vout);
      const own = this.newOutputs.get(k);
      if (own) return { value: own.value, address: own.address, scriptType: own.scriptType };
      const p = prevouts.get(k);
      if (!p) throw new Error(`Missing previous output ${k} (spent at height ${height}). The index is incomplete; reindex from genesis.`);
      return p;
    };

    const coinbase = block.tx[0];

    block.tx.forEach((tx, index) => {
      const isCoinbase = index === 0;
      let flags = 0;
      const outValues = tx.vout.map((o) => toSats(o.value));
      const txOut = outValues.reduce((a, b) => a + b, 0);
      const perAddress = new Map<string, { type: string; received: number; sent: number }>();

      // Outputs
      tx.vout.forEach((o, n) => {
        const address = outputAddress(o.scriptPubKey);
        const row: OutputRow = {
          txid: tx.txid,
          vout: n,
          blockHeight: height,
          value: outValues[n],
          scriptType: o.scriptPubKey.type,
          address,
          scriptHex: o.scriptPubKey.hex,
          spentTxid: null,
          spentVin: null,
          spentHeight: null,
        };
        if (o.scriptPubKey.type === 'nulldata') flags |= TX_FLAG.OP_RETURN;
        this.newOutputs.set(key(tx.txid, n), row);
        if (address) {
          const a = perAddress.get(address) ?? { type: o.scriptPubKey.type, received: 0, sent: 0 };
          a.received += outValues[n];
          perAddress.set(address, a);
        }
      });

      // Inputs
      let txIn = 0;
      const inputStarts: number[] = [];
      if (!isCoinbase) {
        tx.vin.forEach((vin, i) => {
          const p = lookup(vin.txid!, vin.vout!);
          inputStarts.push(txIn);
          txIn += p.value;
          if (vin.txinwitness && vin.txinwitness.length) flags |= TX_FLAG.SEGWIT;
          if (p.scriptType === 'witness_v1_taproot') flags |= TX_FLAG.TAPROOT;
          if (vin.sequence < 0xfffffffe) flags |= TX_FLAG.RBF;
          const own = this.newOutputs.get(key(vin.txid!, vin.vout!));
          if (own) {
            own.spentTxid = tx.txid;
            own.spentVin = i;
            own.spentHeight = height;
          } else {
            this.spends.push([vin.txid!, vin.vout!, tx.txid, i, height]);
          }
          if (p.address) {
            const a = perAddress.get(p.address) ?? { type: p.scriptType, received: 0, sent: 0 };
            a.sent += p.value;
            perAddress.set(p.address, a);
          }
        });
      }
      const fee = isCoinbase ? 0 : txIn - txOut;
      if (!isCoinbase) {
        fees += fee;
        totalOut += txOut;
        feeRates.push(fee / tx.vsize);
      }

      // Inscriptions: existing ones carried by the inputs, plus new envelopes.
      if (!isCoinbase) {
        const carried: { id: string; abs: number; isNew: boolean }[] = [];
        tx.vin.forEach((vin, i) => {
          const k = key(vin.txid!, vin.vout!);
          const here = this.insLoc.get(k);
          if (here) {
            for (const l of here) carried.push({ id: l.id, abs: inputStarts[i] + l.offset, isNew: false });
            this.insLoc.delete(k);
          }
        });
        if (scanInscriptions && tx.vin.some((v) => witnessMayHaveEnvelope(v.txinwitness))) {
          const parsed = parseInscriptions(tx.vin.map((v) => v.txinwitness));
          parsed.forEach((p, k) => {
            const id = `${tx.txid}i${k}`;
            this.newInscriptions.push({
              id,
              number: this.nextNumber++,
              genesisTxid: tx.txid,
              genesisHeight: height,
              genesisIndex: index,
              genesisTime: block.time,
              genesisFee: fee,
              parsed: p,
            });
            const pointer = p.pointer !== null && p.pointer < BigInt(txOut) ? Number(p.pointer) : null;
            carried.push({ id, abs: pointer ?? inputStarts[p.input] ?? 0, isNew: true });
          });
          if (parsed.length) {
            flags |= TX_FLAG.INSCRIPTION;
            inscriptionCount += parsed.length;
          }
        }
        // First in, first out: the n-th sat of the inputs becomes the n-th sat of the outputs.
        for (const c of carried) {
          if (c.abs < txOut) {
            let start = 0;
            let n = 0;
            while (start + outValues[n] <= c.abs) start += outValues[n++];
            this.place(c.id, tx.txid, n, c.abs - start, height, index, c.isNew);
          } else {
            toCoinbase.push({ id: c.id, offset: subsidy + (fees - fee) + (c.abs - txOut), isNew: c.isNew });
          }
        }
      }

      // Runestone
      if (tx.vout.some((o) => o.scriptPubKey.hex.startsWith('6a5d'))) {
        const rs = decodeRunestone(tx.vout.map((o) => o.scriptPubKey.hex));
        if (rs) {
          flags |= TX_FLAG.RUNESTONE;
          runestoneCount++;
          this.runestones.push([
            tx.txid, height, index, rs.cenotaph, rs.etching?.rune ?? null, rs.etching?.spacedRune ?? null,
            rs.etching?.symbol ?? null, !!rs.etching, JSON.stringify(rs),
          ]);
        }
      }

      this.txs.push([
        tx.txid, height, index, tx.version, tx.locktime, tx.size, tx.vsize, tx.weight, fee,
        tx.vin.length, tx.vout.length, isCoinbase ? 0 : txIn, txOut, isCoinbase, flags,
      ]);

      for (const [address, a] of perAddress) {
        this.addressTxs.push([address, height, index, tx.txid, a.received, a.sent]);
        const agg = this.addressAgg.get(address) ?? { type: a.type, received: 0, sent: 0, txs: 0, first: height, last: height };
        agg.received += a.received;
        agg.sent += a.sent;
        agg.txs += 1;
        agg.last = height;
        this.addressAgg.set(address, agg);
      }
    });

    // Inscriptions paid as fees land in the coinbase outputs (subsidy first, then fees in tx order).
    const cbValues = coinbase.vout.map((o) => toSats(o.value));
    const cbTotal = cbValues.reduce((a, b) => a + b, 0);
    for (const c of toCoinbase) {
      if (c.offset < cbTotal) {
        let start = 0;
        let n = 0;
        while (start + cbValues[n] <= c.offset) start += cbValues[n++];
        this.place(c.id, coinbase.txid, n, c.offset - start, height, 0, c.isNew);
      } else {
        this.lose(c.id, height, 0, c.isNew);
      }
    }

    feeRates.sort((a, b) => a - b);
    const median = feeRates.length ? feeRates[Math.floor(feeRates.length / 2)] : null;
    const cbScriptSig = coinbase.vin[0].coinbase ?? '';
    this.blocks.push([
      height, block.hash, block.previousblockhash ?? null, block.time, block.mediantime, block.version, block.bits,
      block.nonce, block.difficulty, block.chainwork, block.merkleroot, block.size, block.strippedsize, block.weight,
      block.tx.length, subsidy, fees, cbTotal, totalOut, this.firstSat, cbScriptSig, coinbaseTag(cbScriptSig),
      feeRates.length ? feeRates[0] : null, median, feeRates.length ? feeRates[feeRates.length - 1] : null,
      inscriptionCount, runestoneCount,
    ]);
    this.firstSat += subsidy;
  }

  private place(id: string, txid: string, vout: number, offset: number, height: number, index: number, isNew: boolean): void {
    const k = key(txid, vout);
    const list = this.insLoc.get(k) ?? [];
    list.push({ id, offset });
    this.insLoc.set(k, list);
    const out = this.newOutputs.get(k)!;
    const move: Move = { id, txid, vout, offset, height, index, address: out.address, value: out.value, lost: false, isNew };
    this.moves.push(move);
    this.finalLoc.set(id, move);
  }

  private lose(id: string, height: number, index: number, isNew: boolean): void {
    const move: Move = { id, txid: null, vout: null, offset: null, height, index, address: null, value: null, lost: true, isNew };
    this.moves.push(move);
    this.finalLoc.set(id, move);
  }

  get nextInscriptionNumber(): number {
    return this.nextNumber;
  }

  get firstSatAfter(): number {
    return this.firstSat;
  }

  async flush(tipHeight: number, tipHash: string): Promise<void> {
    const c = this.client;
    await bulkInsert(c, 'blocks', [
      { name: 'height', type: 'int' }, { name: 'hash', type: 'text' }, { name: 'prev_hash', type: 'text' },
      { name: 'time', type: 'int8' }, { name: 'median_time', type: 'int8' }, { name: 'version', type: 'int' },
      { name: 'bits', type: 'text' }, { name: 'nonce', type: 'int8' }, { name: 'difficulty', type: 'float8' },
      { name: 'chainwork', type: 'text' }, { name: 'merkle_root', type: 'text' }, { name: 'size', type: 'int' },
      { name: 'stripped_size', type: 'int' }, { name: 'weight', type: 'int' }, { name: 'tx_count', type: 'int' },
      { name: 'subsidy', type: 'int8' }, { name: 'fees', type: 'int8' }, { name: 'reward', type: 'int8' },
      { name: 'total_out', type: 'int8' }, { name: 'first_sat', type: 'int8' }, { name: 'coinbase_hex', type: 'text' },
      { name: 'coinbase_tag', type: 'text' }, { name: 'min_fee_rate', type: 'float8' }, { name: 'median_fee_rate', type: 'float8' },
      { name: 'max_fee_rate', type: 'float8' }, { name: 'inscription_count', type: 'int' }, { name: 'runestone_count', type: 'int' },
    ], this.blocks);

    // Duplicate coinbase txids (possible on chains without BIP34) keep the first occurrence, as BIP30 does.
    await bulkInsert(c, 'txs', [
      { name: 'txid', type: 'text' }, { name: 'block_height', type: 'int' }, { name: 'block_index', type: 'int' },
      { name: 'version', type: 'int' }, { name: 'locktime', type: 'int8' }, { name: 'size', type: 'int' },
      { name: 'vsize', type: 'int' }, { name: 'weight', type: 'int' }, { name: 'fee', type: 'int8' },
      { name: 'input_count', type: 'int' }, { name: 'output_count', type: 'int' }, { name: 'total_in', type: 'int8' },
      { name: 'total_out', type: 'int8' }, { name: 'is_coinbase', type: 'bool' }, { name: 'flags', type: 'int' },
    ], this.txs, 'ON CONFLICT (txid) DO NOTHING');

    await bulkInsert(c, 'outputs', [
      { name: 'txid', type: 'text' }, { name: 'vout', type: 'int' }, { name: 'block_height', type: 'int' },
      { name: 'value', type: 'int8' }, { name: 'script_type', type: 'text' }, { name: 'address', type: 'text' },
      { name: 'script_hex', type: 'text' }, { name: 'spent_txid', type: 'text' }, { name: 'spent_vin', type: 'int' },
      { name: 'spent_height', type: 'int' },
    ], [...this.newOutputs.values()].map((o) => [
      o.txid, o.vout, o.blockHeight, o.value, o.scriptType, o.address, o.scriptHex, o.spentTxid, o.spentVin, o.spentHeight,
    ]), 'ON CONFLICT (txid, vout) DO NOTHING');

    for (let i = 0; i < this.spends.length; i += 5000) {
      const part = this.spends.slice(i, i + 5000);
      await c.query(
        `UPDATE outputs o SET spent_txid = s.stxid, spent_vin = s.svin, spent_height = s.sh
           FROM unnest($1::text[], $2::int[], $3::text[], $4::int[], $5::int[]) AS s(txid, vout, stxid, svin, sh)
          WHERE o.txid = s.txid AND o.vout = s.vout`,
        [part.map((s) => s[0]), part.map((s) => s[1]), part.map((s) => s[2]), part.map((s) => s[3]), part.map((s) => s[4])],
      );
    }

    await bulkInsert(c, 'address_txs', [
      { name: 'address', type: 'text' }, { name: 'block_height', type: 'int' }, { name: 'block_index', type: 'int' },
      { name: 'txid', type: 'text' }, { name: 'received', type: 'int8' }, { name: 'sent', type: 'int8' },
    ], this.addressTxs, 'ON CONFLICT DO NOTHING');

    const agg = [...this.addressAgg.entries()];
    for (let i = 0; i < agg.length; i += 5000) {
      const part = agg.slice(i, i + 5000);
      await c.query(
        `INSERT INTO addresses (address, script_type, received, sent, tx_count, first_height, last_height)
         SELECT * FROM unnest($1::text[], $2::text[], $3::int8[], $4::int8[], $5::int[], $6::int[], $7::int[])
         ON CONFLICT (address) DO UPDATE SET
           received = addresses.received + EXCLUDED.received,
           sent = addresses.sent + EXCLUDED.sent,
           tx_count = addresses.tx_count + EXCLUDED.tx_count,
           first_height = LEAST(addresses.first_height, EXCLUDED.first_height),
           last_height = GREATEST(addresses.last_height, EXCLUDED.last_height)`,
        [
          part.map(([a]) => a), part.map(([, v]) => v.type), part.map(([, v]) => v.received), part.map(([, v]) => v.sent),
          part.map(([, v]) => v.txs), part.map(([, v]) => v.first), part.map(([, v]) => v.last),
        ],
      );
    }

    const moveCounts = new Map<string, number>();
    for (const m of this.moves) moveCounts.set(m.id, (moveCounts.get(m.id) ?? 0) + 1);

    // New inscriptions (rare compared with transactions, so one statement each keeps the code simple).
    for (const ins of this.newInscriptions) {
      const p = ins.parsed;
      const loc = this.finalLoc.get(ins.id)!;
      const body = p.body ?? null;
      const tooBig = body !== null && body.length > config.indexer.maxContentBytes;
      const brc20 = p.contentEncoding ? null : detectBrc20(p.contentType, body);
      const rune = p.rune && p.rune.length <= 16 ? runeName(leUint(p.rune)) : null;
      const transfers = (moveCounts.get(ins.id) ?? 1) - 1;
      await c.query(
        `INSERT INTO inscriptions (id, number, genesis_txid, genesis_height, genesis_index, genesis_time, genesis_fee,
           input_index, content_type, content_encoding, content_length, content_kind, body, body_truncated, metaprotocol,
           metadata, parents, delegate, pointer, rune, flags, brc20, location_txid, location_vout, location_offset,
           location_height, address, output_value, lost, transfer_count,
           meta_json, meta_error, title, event_date, categories, locations, tags, is_news, derived_version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
           -- An inscription that only delegates shows its delegate's kind of content.
           COALESCE(CASE WHEN $18::text IS NOT NULL AND $9::text IS NULL THEN (SELECT content_kind FROM inscriptions WHERE id = $18::text) END, $12),
           $13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,
           $31::jsonb,$32,$33,$34::date,$35::text[],$36::text[],$37::text[],$38,$39)
         ON CONFLICT (id) DO NOTHING`,
        [
          ins.id, ins.number, ins.genesisTxid, ins.genesisHeight, ins.genesisIndex, ins.genesisTime, ins.genesisFee,
          p.input, p.contentType, p.contentEncoding, body?.length ?? 0, contentKind(p.contentType), tooBig ? null : body,
          tooBig, p.metaprotocol, p.metadata, p.parents, p.delegate, p.pointer !== null ? p.pointer.toString() : null, rune,
          p.flags, brc20 ? JSON.stringify(brc20) : null, loc.txid, loc.vout, loc.offset, loc.height, loc.address, loc.value,
          loc.lost, Math.max(0, transfers),
          ...derivedValues(deriveMetadata(p.metadata, p.metaprotocol, p.contentType)),
        ],
      );
    }

    // Existing inscriptions that moved: write their final location and count the transfers.
    const newIds = new Set(this.newInscriptions.map((n) => n.id));
    const moved = [...this.finalLoc.values()].filter((m) => !newIds.has(m.id));
    if (moved.length) {
      const counts = moveCounts;
      await c.query(
        `UPDATE inscriptions i SET location_txid = m.txid, location_vout = m.vout, location_offset = m.off,
                location_height = m.h, address = m.address, output_value = m.value, lost = m.lost,
                transfer_count = i.transfer_count + m.n
           FROM unnest($1::text[], $2::text[], $3::int[], $4::int8[], $5::int[], $6::text[], $7::int8[], $8::bool[], $9::int[])
                AS m(id, txid, vout, off, h, address, value, lost, n)
          WHERE i.id = m.id`,
        [
          moved.map((m) => m.id), moved.map((m) => m.txid), moved.map((m) => m.vout), moved.map((m) => m.offset),
          moved.map((m) => m.height), moved.map((m) => m.address), moved.map((m) => m.value), moved.map((m) => m.lost),
          moved.map((m) => counts.get(m.id) ?? 1),
        ],
      );
    }

    await bulkInsert(c, 'inscription_transfers', [
      { name: 'inscription_id', type: 'text' }, { name: 'txid', type: 'text' }, { name: 'block_height', type: 'int' },
      { name: 'block_index', type: 'int' }, { name: 'vout', type: 'int' }, { name: 'offset', type: 'int8' },
      { name: 'address', type: 'text' }, { name: 'value', type: 'int8' }, { name: 'lost', type: 'bool' },
    ], this.moves.map((m) => [m.id, m.txid, m.height, m.index, m.vout, m.offset, m.address, m.value, m.lost]));

    await bulkInsert(c, 'runestones', [
      { name: 'txid', type: 'text' }, { name: 'block_height', type: 'int' }, { name: 'block_index', type: 'int' },
      { name: 'cenotaph', type: 'bool' }, { name: 'rune', type: 'text' }, { name: 'spaced_rune', type: 'text' },
      { name: 'symbol', type: 'text' }, { name: 'is_etching', type: 'bool' }, { name: 'data', type: 'jsonb' },
    ], this.runestones, 'ON CONFLICT (txid) DO NOTHING');

    await setMeta('tip_height', String(tipHeight), c);
    await setMeta('tip_hash', tipHash, c);
  }
}

export type { RpcTx };
