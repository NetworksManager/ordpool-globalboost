/**
 * Keeps an in-memory view of the node's mempool: fee data for every
 * transaction, decoded inputs and outputs for address pages, projected blocks
 * for the fee-rate strip, and recommended fees.
 */
import { deriveMetadata, type DerivedMetadata } from '../lib/derived.js';
import { EventEmitter } from 'node:events';
import { config } from '../config.js';
import { pool } from '../db/index.js';
import { rpc, toSats, type RpcTx } from '../lib/rpc.js';
import { log } from '../lib/log.js';
import { MAX_BLOCK_WEIGHT } from '../lib/chain.js';
import { outputAddress } from '../indexer/batch.js';
import { witnessMayHaveEnvelope, parseInscriptions } from '../lib/inscription.js';

interface RawMempoolEntry {
  vsize: number;
  weight: number;
  time: number;
  height: number;
  descendantcount: number;
  descendantsize: number;
  ancestorcount: number;
  ancestorsize: number;
  depends: string[];
  fees: { base: number; modified: number; ancestor: number; descendant: number };
  'bip125-replaceable'?: boolean;
}

export interface MempoolEntry {
  txid: string;
  vsize: number;
  weight: number;
  fee: number;
  feeRate: number;
  effectiveFeeRate: number;
  time: number;
}

export interface DecodedMempoolTx {
  txid: string;
  vin: { txid: string; vout: number; value: number | null; address: string | null }[];
  vout: { value: number; address: string | null; type: string }[];
  inscriptions: number;
  runestone: boolean;
  /** OP_RETURN outputs (other than runestones), for the live feed. */
  opReturns: { vout: number; scriptHex: string; value: number }[];
  /** Unconfirmed inscriptions that carry metadata or a metaprotocol, for the live feed. */
  pending: PendingInscription[];
}

export interface PendingInscription {
  id: string;
  txid: string;
  contentType: string | null;
  contentLength: number;
  metaprotocol: string | null;
  derived: DerivedMetadata;
  /** Receiving address: the output the inscription lands on (first output for a plain reveal). */
  address: string | null;
}

export interface ProjectedBlock {
  index: number;
  txCount: number;
  vsize: number;
  weight: number;
  totalFees: number;
  medianFee: number;
  feeRange: number[];
}

export interface RecommendedFees {
  fastestFee: number;
  halfHourFee: number;
  hourFee: number;
  economyFee: number;
  minimumFee: number;
}

export interface MempoolSummary {
  count: number;
  vsize: number;
  totalFees: number;
  minFeeRate: number;
  projectedBlocks: ProjectedBlock[];
  recommended: RecommendedFees;
  histogram: [number, number][];
  updatedAt: number;
}

const FEE_LEVELS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 125, 150, 175, 200, 250, 300, 350, 400, 500, 600, 700, 800, 900, 1000, 1200, 1500, 2000];

export class MempoolMonitor extends EventEmitter {
  entries = new Map<string, MempoolEntry>();
  decoded = new Map<string, DecodedMempoolTx>();
  summary: MempoolSummary = {
    count: 0,
    vsize: 0,
    totalFees: 0,
    minFeeRate: 1,
    projectedBlocks: [],
    recommended: { fastestFee: 1, halfHourFee: 1, hourFee: 1, economyFee: 1, minimumFee: 1 },
    histogram: [],
    updatedAt: 0,
  };
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  start(): void {
    const tick = async () => {
      if (this.running) return;
      this.running = true;
      try {
        await this.poll();
      } catch (err) {
        log.warn({ err: (err as Error).message }, 'mempool poll failed');
      } finally {
        this.running = false;
      }
    };
    void tick();
    this.timer = setInterval(tick, config.mempool.pollMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async poll(): Promise<void> {
    const [raw, info] = await rpc.batch<any>([
      ['getrawmempool', [true]],
      ['getmempoolinfo', []],
    ]);
    const mempool = raw as Record<string, RawMempoolEntry>;
    const seen = new Set<string>();
    for (const [txid, e] of Object.entries(mempool)) {
      seen.add(txid);
      const fee = toSats(e.fees.base);
      const ancestorFee = toSats(e.fees.ancestor);
      const feeRate = fee / e.vsize;
      const ancestorRate = ancestorFee / e.ancestorsize;
      this.entries.set(txid, {
        txid,
        vsize: e.vsize,
        weight: e.weight,
        fee,
        feeRate,
        // A child of a low-fee parent is mined at the package (ancestor) rate.
        effectiveFeeRate: Math.min(feeRate, ancestorRate),
        time: e.time,
      });
    }
    for (const txid of this.entries.keys()) if (!seen.has(txid)) this.entries.delete(txid);
    for (const txid of this.decoded.keys()) if (!seen.has(txid)) this.decoded.delete(txid);

    await this.decodeNew();
    this.summary = this.buildSummary(info.mempoolminfee ?? 0.00001);
    this.emit('update', this.summary);
  }

  private async decodeNew(): Promise<void> {
    if (this.decoded.size >= config.mempool.maxDecoded) return;
    const todo = [...this.entries.values()]
      .filter((e) => !this.decoded.has(e.txid))
      .sort((a, b) => b.time - a.time)
      .slice(0, Math.min(config.mempool.decodePerPoll, config.mempool.maxDecoded - this.decoded.size));
    if (todo.length === 0) return;
    const txs = await rpc.batchSettled<RpcTx>(todo.map((e) => ['getrawtransaction', [e.txid, true]]));
    const fresh = txs.filter((t): t is RpcTx => t !== null);

    // Values and addresses of the coins being spent: from the index, or from other mempool transactions.
    const wantTx: string[] = [];
    const wantVout: number[] = [];
    for (const tx of fresh) for (const v of tx.vin) if (v.txid) { wantTx.push(v.txid); wantVout.push(v.vout!); }
    const prev = new Map<string, { value: number; address: string | null }>();
    if (wantTx.length) {
      const res = await pool.query(
        `SELECT o.txid, o.vout, o.value, o.address FROM outputs o
           JOIN unnest($1::text[], $2::int[]) AS w(txid, vout) ON o.txid = w.txid AND o.vout = w.vout`,
        [wantTx, wantVout],
      );
      for (const r of res.rows) prev.set(`${r.txid}:${r.vout}`, { value: r.value, address: r.address });
    }
    const outs = new Map<string, { value: number; address: string | null }>();
    for (const tx of fresh) tx.vout.forEach((o) => outs.set(`${tx.txid}:${o.n}`, { value: toSats(o.value), address: outputAddress(o.scriptPubKey) }));
    for (const d of this.decoded.values()) d.vout.forEach((o, n) => outs.set(`${d.txid}:${n}`, o));

    let feedChanged = false;
    for (const tx of fresh) {
      const parsed = tx.vin.some((v) => witnessMayHaveEnvelope(v.txinwitness)) ? parseInscriptions(tx.vin.map((v) => v.txinwitness)) : [];
      const inscriptions = parsed.length;
      const pending: PendingInscription[] = [];
      parsed.forEach((p, k) => {
        if (!p.metadata && !p.metaprotocol) return;
        pending.push({
          id: `${tx.txid}i${k}`,
          txid: tx.txid,
          contentType: p.contentType,
          contentLength: p.body?.length ?? 0,
          metaprotocol: p.metaprotocol,
          derived: deriveMetadata(p.metadata, p.metaprotocol, p.contentType),
          address: tx.vout[0] ? outputAddress(tx.vout[0].scriptPubKey) : null,
        });
      });
      const opReturns = tx.vout
        .filter((o) => o.scriptPubKey.type === 'nulldata' && !o.scriptPubKey.hex.startsWith('6a5d'))
        .map((o) => ({ vout: o.n, scriptHex: o.scriptPubKey.hex, value: toSats(o.value) }));
      if (opReturns.length || pending.some((x) => x.derived.isNews)) feedChanged = true;
      this.decoded.set(tx.txid, {
        txid: tx.txid,
        vin: tx.vin
          .filter((v) => v.txid)
          .map((v) => {
            const p = prev.get(`${v.txid}:${v.vout}`) ?? outs.get(`${v.txid}:${v.vout}`);
            return { txid: v.txid!, vout: v.vout!, value: p?.value ?? null, address: p?.address ?? null };
          }),
        vout: tx.vout.map((o) => ({ value: toSats(o.value), address: outputAddress(o.scriptPubKey), type: o.scriptPubKey.type })),
        inscriptions,
        runestone: tx.vout.some((o) => o.scriptPubKey.hex.startsWith('6a5d')),
        opReturns,
        pending,
      });
    }
    if (feedChanged) this.emit('feed');
  }

  private buildSummary(minFeeBstyPerKvB: number): MempoolSummary {
    const minFeeRate = Math.max(toSats(minFeeBstyPerKvB) / 1000, 0.001);
    const sorted = [...this.entries.values()].sort((a, b) => b.effectiveFeeRate - a.effectiveFeeRate);
    const blocks: ProjectedBlock[] = [];
    const limit = MAX_BLOCK_WEIGHT - 4000;
    let cur: MempoolEntry[] = [];
    let curWeight = 0;
    const close = (list: MempoolEntry[], weight: number) => {
      const rates = list.map((e) => e.effectiveFeeRate).sort((a, b) => a - b);
      const pick = (p: number) => rates[Math.min(rates.length - 1, Math.floor(p * rates.length))];
      blocks.push({
        index: blocks.length,
        txCount: list.length,
        vsize: list.reduce((a, e) => a + e.vsize, 0),
        weight,
        totalFees: list.reduce((a, e) => a + e.fee, 0),
        medianFee: rates.length ? pick(0.5) : 0,
        feeRange: rates.length ? [rates[0], pick(0.1), pick(0.25), pick(0.5), pick(0.75), pick(0.9), rates[rates.length - 1]] : [],
      });
    };
    for (const e of sorted) {
      // After seven full blocks, everything else goes into one last "and more" block.
      if (curWeight + e.weight > limit && blocks.length < 7) {
        close(cur, curWeight);
        cur = [];
        curWeight = 0;
      }
      cur.push(e);
      curWeight += e.weight;
    }
    if (cur.length) close(cur, curWeight);

    const totalVsize = sorted.reduce((a, e) => a + e.vsize, 0);
    const round = (x: number) => Math.max(Math.ceil(x * 100) / 100, minFeeRate);
    const at = (i: number) => (blocks[i] ? round(blocks[i].medianFee) : minFeeRate);
    const firstFull = blocks[0] && blocks[0].weight > limit * 0.8;
    const recommended: RecommendedFees = {
      fastestFee: firstFull ? at(0) : minFeeRate,
      halfHourFee: blocks.length > 2 ? at(2) : minFeeRate,
      hourFee: blocks.length > 5 ? at(5) : minFeeRate,
      economyFee: minFeeRate,
      minimumFee: minFeeRate,
    };
    recommended.halfHourFee = Math.min(recommended.halfHourFee, recommended.fastestFee);
    recommended.hourFee = Math.min(recommended.hourFee, recommended.halfHourFee);
    // Economy: twice the minimum, but never above the one-hour estimate.
    recommended.economyFee = Math.max(minFeeRate, Math.min(minFeeRate * 2, recommended.hourFee));

    const histogram: [number, number][] = [];
    for (let i = FEE_LEVELS.length - 1; i >= 0; i--) {
      const lo = FEE_LEVELS[i];
      const hi = FEE_LEVELS[i + 1] ?? Infinity;
      const vsize = sorted.filter((e) => e.effectiveFeeRate >= lo && e.effectiveFeeRate < hi).reduce((a, e) => a + e.vsize, 0);
      if (vsize) histogram.push([lo, vsize]);
    }
    const below = sorted.filter((e) => e.effectiveFeeRate < FEE_LEVELS[0]).reduce((a, e) => a + e.vsize, 0);
    if (below) histogram.push([0, below]);

    return {
      count: sorted.length,
      vsize: totalVsize,
      totalFees: sorted.reduce((a, e) => a + e.fee, 0),
      minFeeRate,
      projectedBlocks: blocks,
      recommended,
      histogram,
      updatedAt: Date.now(),
    };
  }

  /** Unconfirmed transactions that pay to or spend from an address, with the net change for it. */
  forAddress(address: string): { txid: string; received: number; sent: number; time: number }[] {
    const out: { txid: string; received: number; sent: number; time: number }[] = [];
    for (const d of this.decoded.values()) {
      const received = d.vout.filter((o) => o.address === address).reduce((a, o) => a + o.value, 0);
      const sent = d.vin.filter((i) => i.address === address).reduce((a, i) => a + (i.value ?? 0), 0);
      if (received || sent) out.push({ txid: d.txid, received, sent, time: this.entries.get(d.txid)?.time ?? 0 });
    }
    return out.sort((a, b) => b.time - a.time);
  }

  /** Outputs of mempool transactions that spend a given outpoint (for "spent by" links). */
  spenderOf(txid: string, vout: number): string | null {
    for (const d of this.decoded.values()) if (d.vin.some((i) => i.txid === txid && i.vout === vout)) return d.txid;
    return null;
  }

  /** Unconfirmed outputs paying to an address that no other mempool transaction spends. */
  utxosFor(address: string): { txid: string; vout: number; value: number; time: number }[] {
    const spent = new Set<string>();
    for (const d of this.decoded.values()) for (const i of d.vin) spent.add(`${i.txid}:${i.vout}`);
    const out: { txid: string; vout: number; value: number; time: number }[] = [];
    for (const d of this.decoded.values()) {
      d.vout.forEach((o, n) => {
        if (o.address === address && !spent.has(`${d.txid}:${n}`)) out.push({ txid: d.txid, vout: n, value: o.value, time: this.entries.get(d.txid)?.time ?? 0 });
      });
    }
    return out.sort((a, b) => b.time - a.time);
  }

  /** Confirmed outputs that a mempool transaction already spends. */
  isSpentInMempool(txid: string, vout: number): boolean {
    return this.spenderOf(txid, vout) !== null;
  }

  /** Unconfirmed OP_RETURN outputs and metadata inscriptions for the live feed, newest first. */
  feed(): { opReturns: (DecodedMempoolTx['opReturns'][number] & { txid: string; time: number })[]; inscriptions: (PendingInscription & { time: number })[] } {
    const opReturns: (DecodedMempoolTx['opReturns'][number] & { txid: string; time: number })[] = [];
    const inscriptions: (PendingInscription & { time: number })[] = [];
    for (const d of this.decoded.values()) {
      const time = this.entries.get(d.txid)?.time ?? 0;
      for (const o of d.opReturns) opReturns.push({ ...o, txid: d.txid, time });
      for (const p of d.pending) inscriptions.push({ ...p, time });
    }
    opReturns.sort((a, b) => b.time - a.time);
    inscriptions.sort((a, b) => b.time - a.time);
    return { opReturns, inscriptions };
  }

  recent(limit = 10): (MempoolEntry & { value: number; inscriptions: number })[] {
    return [...this.entries.values()]
      .sort((a, b) => b.time - a.time)
      .slice(0, limit)
      .map((e) => {
        const d = this.decoded.get(e.txid);
        return { ...e, value: d ? d.vout.reduce((a, o) => a + o.value, 0) : 0, inscriptions: d?.inscriptions ?? 0 };
      });
  }
}
