import { assignOrdNumbers, backfillAll } from './derive.js';
import { EventEmitter } from 'node:events';
import { config } from '../config.js';
import { pool, one, getMeta, setMeta, withTransaction } from '../db/index.js';
import { rpc, type RpcBlock } from '../lib/rpc.js';
import { log } from '../lib/log.js';
import type { ChainName } from '../lib/chain.js';
import { BatchWriter } from './batch.js';
import { rollbackTo } from './rollback.js';

const INDEXER_LOCK = 727002;

export interface IndexerStatus {
  chain: ChainName | null;
  nodeHeight: number | null;
  indexedHeight: number | null;
  syncing: boolean;
  progress: number;
  blocksPerSecond: number;
  lastError: string | null;
  lastBlockAt: number | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Indexer extends EventEmitter {
  status: IndexerStatus = {
    chain: null,
    nodeHeight: null,
    indexedHeight: null,
    syncing: false,
    progress: 0,
    blocksPerSecond: 0,
    lastError: null,
    lastBlockAt: null,
  };
  private stopped = false;
  private lockClient: import('pg').PoolClient | null = null;

  async start(): Promise<void> {
    this.lockClient = await pool.connect();
    const got = await this.lockClient.query('SELECT pg_try_advisory_lock($1) AS ok', [INDEXER_LOCK]);
    if (!got.rows[0].ok) {
      this.lockClient.release();
      this.lockClient = null;
      throw new Error('Another indexer is already running against this database');
    }
    await this.checkChain();
    await backfillAll(this.status.chain ?? 'main');
    void this.loop();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.lockClient) {
      await this.lockClient.query('SELECT pg_advisory_unlock($1)', [INDEXER_LOCK]).catch(() => undefined);
      this.lockClient.release();
      this.lockClient = null;
    }
  }

  /** Refuses to mix networks in one database (for example a regtest node pointed at a mainnet index). */
  private async checkChain(): Promise<void> {
    const info = await rpc.call<{ chain: ChainName }>('getblockchaininfo');
    const genesis = await rpc.call<string>('getblockhash', 0);
    const storedChain = await getMeta('chain');
    const storedGenesis = await getMeta('genesis_hash');
    if (storedChain && storedChain !== info.chain) {
      throw new Error(`The database holds the ${storedChain} chain but the node is on ${info.chain}. Use a separate database per network.`);
    }
    if (storedGenesis && storedGenesis !== genesis) {
      throw new Error(`Genesis block mismatch: database ${storedGenesis}, node ${genesis}. Use a separate database per network.`);
    }
    await setMeta('chain', info.chain);
    await setMeta('genesis_hash', genesis);
    this.status.chain = info.chain;
  }

  private async loop(): Promise<void> {
    let prefetch: { heights: number[]; promise: Promise<RpcBlock[]> } | null = null;
    while (!this.stopped) {
      try {
        const nodeHeight = await rpc.call<number>('getblockcount');
        this.status.nodeHeight = nodeHeight;
        const tip = await one<{ height: number; hash: string }>('SELECT height, hash FROM blocks ORDER BY height DESC LIMIT 1');
        const indexed = tip?.height ?? -1;
        this.status.indexedHeight = tip ? tip.height : null;

        if (tip) {
          const nodeHash = tip.height <= nodeHeight ? await rpc.call<string>('getblockhash', tip.height) : null;
          if (nodeHash !== tip.hash) {
            prefetch = null;
            await this.handleReorg(tip.height, nodeHeight);
            continue;
          }
        }

        if (indexed >= nodeHeight) {
          this.status.syncing = false;
          this.status.progress = 1;
          prefetch = null;
          await this.waitForBlock();
          continue;
        }

        this.status.syncing = nodeHeight - indexed > 2;
        const heights = this.nextHeights(indexed + 1, nodeHeight);
        const blocks = prefetch && prefetch.heights[0] === heights[0] ? await prefetch.promise : await this.fetchBlocks(heights);
        prefetch = null;

        // Cut the batch where it gets too large in transactions.
        const batch: RpcBlock[] = [];
        let txCount = 0;
        for (const b of blocks) {
          batch.push(b);
          txCount += b.tx.length;
          if (txCount >= config.indexer.batchTxs) break;
        }

        // Start fetching the following blocks while this batch is written.
        const last = batch[batch.length - 1].height;
        if (last < nodeHeight) {
          const nextHeights = this.nextHeights(last + 1, nodeHeight);
          prefetch = { heights: nextHeights, promise: this.fetchBlocks(nextHeights) };
          prefetch.promise.catch(() => undefined);
        }

        const started = Date.now();
        const written = await this.writeBatch(batch, tip);
        if (!written) {
          prefetch = null;
          continue;
        }
        const secs = Math.max((Date.now() - started) / 1000, 0.001);
        this.status.blocksPerSecond = batch.length / secs;
        this.status.indexedHeight = last;
        this.status.progress = nodeHeight > 0 ? last / nodeHeight : 1;
        this.status.lastError = null;
        this.status.lastBlockAt = Date.now();
        if (this.status.syncing) {
          log.info({ height: last, node: nodeHeight, txs: txCount, bps: Math.round(this.status.blocksPerSecond) }, 'indexed batch');
        } else {
          log.info({ height: last, hash: batch[batch.length - 1].hash, txs: txCount }, 'new block');
        }
        this.emit('block', last);
      } catch (err) {
        this.status.lastError = (err as Error).message;
        log.error({ err }, 'indexer error, retrying in 10 s');
        prefetch = null;
        await sleep(10_000);
      }
    }
  }

  private nextHeights(from: number, nodeHeight: number): number[] {
    const to = Math.min(nodeHeight, from + config.indexer.batchBlocks - 1);
    const out: number[] = [];
    for (let h = from; h <= to; h++) out.push(h);
    return out;
  }

  private async fetchBlocks(heights: number[]): Promise<RpcBlock[]> {
    const hashes = await rpc.batch<string>(heights.map((h) => ['getblockhash', [h]]));
    const blocks: RpcBlock[] = new Array(hashes.length);
    const concurrency = 4;
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(concurrency, hashes.length) }, async () => {
        while (next < hashes.length) {
          const i = next++;
          blocks[i] = await rpc.call<RpcBlock>('getblock', hashes[i], 2);
        }
      }),
    );
    return blocks;
  }

  /** Writes a batch. Returns false if the blocks no longer connect to the indexed tip (a reorg started). */
  private async writeBatch(batch: RpcBlock[], tip: { height: number; hash: string } | null): Promise<boolean> {
    let prevHash = tip?.hash ?? null;
    for (const b of batch) {
      if ((b.previousblockhash ?? null) !== prevHash) {
        log.warn({ height: b.height }, 'fetched block does not connect to the indexed tip; rechecking chain');
        return false;
      }
      prevHash = b.hash;
    }
    const chain = this.status.chain ?? 'main';
    await withTransaction(async (client) => {
      const prev = tip
        ? (await client.query('SELECT first_sat + subsidy AS next FROM blocks WHERE height = $1', [tip.height])).rows[0].next
        : 0;
      const nextNumber = (await client.query('SELECT COALESCE(max(number) + 1, 0) AS n FROM inscriptions')).rows[0].n;
      const writer = new BatchWriter(client, chain, Number(prev), Number(nextNumber));
      const prevouts = await writer.prepare(batch);
      for (const b of batch) writer.addBlock(b, prevouts);
      const last = batch[batch.length - 1];
      await writer.flush(last.height, last.hash);
      await assignOrdNumbers(client, chain);
      await client.query('SELECT pg_notify($1, $2)', ['ordpool_block', String(last.height)]);
    });
    return true;
  }

  private async handleReorg(tipHeight: number, nodeHeight: number): Promise<void> {
    // Walk back until the indexed hash matches the node's hash at the same height.
    let h = Math.min(tipHeight, nodeHeight);
    let fork = -1;
    while (h >= 0) {
      const from = Math.max(0, h - 19);
      const heights = Array.from({ length: h - from + 1 }, (_, i) => h - i);
      const nodeHashes = await rpc.batch<string>(heights.map((x) => ['getblockhash', [x]]));
      const rows = await pool.query<{ height: number; hash: string }>('SELECT height, hash FROM blocks WHERE height = ANY($1::int[])', [heights]);
      const dbHash = new Map(rows.rows.map((r) => [r.height, r.hash]));
      const match = heights.findIndex((x, i) => dbHash.get(x) === nodeHashes[i]);
      if (match >= 0) {
        fork = heights[match];
        break;
      }
      h = from - 1;
    }
    const depth = tipHeight - fork;
    log.warn({ fork, tipHeight, depth }, 'chain reorganization: rolling back');
    await withTransaction((client) => rollbackTo(client, fork + 1));
    this.emit('reorg', fork);
  }

  private async waitForBlock(): Promise<void> {
    try {
      // Returns as soon as the node connects a block, or after the timeout.
      await rpc.call('waitfornewblock', config.indexer.pollMs);
    } catch {
      await sleep(config.indexer.pollMs);
    }
  }
}
