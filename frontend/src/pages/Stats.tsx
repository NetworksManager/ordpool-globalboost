import { useState } from 'react';
import { Card, KV, Loading, Stat, AddressLink, Amount, Badge } from '../components/ui';
import { LineChart } from '../components/Charts';
import { useApi, useTitle } from '../lib/hooks';
import { useLive } from '../lib/live';
import { bsty, bytes, compact, difficulty, duration, hashrate, num } from '../lib/format';

export interface Stats {
  chain: string;
  node: { version: number; subversion: string; connections: number; relayFee: number } | null;
  blocks: number | null;
  headers: number | null;
  indexedHeight: number | null;
  difficulty: number | null;
  networkHashps: number | null;
  chainSizeBytes: number | null;
  avgBlockTime: number | null;
  issuedSupply: number;
  currentSubsidy: number | null;
  nextHalving: { height: number; blocksLeft: number; subsidyAfter: number } | null;
  segwitActive: boolean | null;
  taprootActive: boolean | null;
  taprootStatus: string | null;
  counts: { inscriptions: number; runestones: number; brc20Inscriptions: number; transactionsEstimate: number; addressesEstimate: number };
  last24h: { blocks: number; txs: number; fees: number; inscriptions: number; avgBlockSize: number } | null;
  mempool: { count: number; vsize: number; totalFees: number; minFeeRate: number };
}

const CHARTS: [string, string, (v: number) => string][] = [
  ['hashrate', 'Hashrate', (v) => hashrate(v)],
  ['difficulty', 'Difficulty', (v) => difficulty(v)],
  ['tx-count', 'Transactions per day', (v) => compact(v, 1)],
  ['inscriptions', 'Inscriptions per day', (v) => compact(v, 1)],
  ['block-size', 'Average block size', (v) => bytes(Math.round(v))],
  ['fees', 'Fees per day (BSTY)', (v) => bsty(Math.round(v), { decimals: 3 })],
];

function ChartCard({ metric, title, format }: { metric: string; title: string; format: (v: number) => string }) {
  const [period, setPeriod] = useState('1y');
  const { data } = useApi<[number, number | null][]>(`/charts/${metric}?period=${period}`);
  return (
    <Card title={title} more={
      <span className="chips">
        {['1m', '6m', '1y', 'all'].map((p) => <button key={p} className={`chip ${p === period ? 'active' : ''}`} onClick={() => setPeriod(p)}>{p}</button>)}
      </span>
    }>
      {!data ? <Loading /> : <LineChart data={data} format={format} />}
    </Card>
  );
}

export function StatsPage() {
  useTitle('Network stats');
  const { blockTick } = useLive();
  const { data: s } = useApi<Stats>('/stats', [blockTick]);
  const rich = useApi<{ address: string; typeName: string; balance: number; txCount: number }[]>('/richlist?limit=25', [blockTick]);
  return (
    <>
      <div className="page-head"><div className="title"><span className="eyebrow">Network</span><h1>GlobalBoost network stats</h1></div></div>
      {!s ? <Card><Loading /></Card> : (
        <>
          <div className="grid grid-4">
            <Stat label="Hashrate" value={hashrate(s.networkHashps)} sub="estimated from recent blocks" />
            <Stat label="Difficulty" value={difficulty(s.difficulty)} />
            <Stat label="Average block time" value={s.avgBlockTime ? duration(s.avgBlockTime) : '–'} sub="target 10 min" />
            <Stat label="Supply issued" value={`${bsty(s.issuedSupply, { decimals: 0 })} BSTY`} />
          </div>
          <div className="grid grid-2">
            <Card title="Chain">
              <KV rows={[
                ['Network', <Badge key="n" tone={s.chain === 'main' ? 'green' : 'amber'}>{s.chain === 'main' ? 'mainnet' : s.chain}</Badge>],
                ['Blocks (node / indexed)', `${num(s.blocks)} / ${num(s.indexedHeight)}`],
                ['Block reward', s.currentSubsidy !== null ? <Amount key="r" boosts={s.currentSubsidy} /> : '–'],
                ['Next halving', s.nextHalving ? `block ${num(s.nextHalving.height)} (${num(s.nextHalving.blocksLeft)} blocks, about ${duration(s.nextHalving.blocksLeft * 600)})` : '–'],
                ['SegWit', s.segwitActive ? 'active' : s.segwitActive === false ? 'not active' : '–'],
                ['Taproot', s.taprootActive ? 'active' : s.taprootStatus ?? '–'],
                ['Chain size on disk', bytes(s.chainSizeBytes)],
              ]} />
            </Card>
            <Card title="Activity">
              <KV rows={[
                ['Transactions (all time, approx.)', num(s.counts.transactionsEstimate)],
                ['Addresses (approx.)', num(s.counts.addressesEstimate)],
                ['Inscriptions', num(s.counts.inscriptions)],
                ['BRC-20 inscriptions', num(s.counts.brc20Inscriptions)],
                ['Runestones', num(s.counts.runestones)],
                ['Blocks in the last 24 h', num(s.last24h?.blocks)],
                ['Node', s.node ? `${s.node.subversion} · ${s.node.connections} peers` : '–'],
              ]} />
            </Card>
          </div>
        </>
      )}
      <div className="grid grid-2">
        {CHARTS.map(([m, t, f]) => <ChartCard key={m} metric={m} title={t} format={f} />)}
      </div>
      <Card title="Largest balances">
        {!rich.data ? <Loading /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>#</th><th>Address</th><th>Type</th><th className="r">Balance</th><th className="r">Txs</th></tr></thead>
              <tbody>
                {rich.data.map((r, i) => (
                  <tr key={r.address}>
                    <td className="muted">{i + 1}</td>
                    <td><AddressLink address={r.address} shorten={14} /></td>
                    <td className="muted small">{r.typeName}</td>
                    <td className="r"><Amount boosts={r.balance} /></td>
                    <td className="r">{num(r.txCount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
