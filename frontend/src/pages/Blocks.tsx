import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { Card, ErrorBox, Hash, KV, Loading, Pager, TimeAgo, Amount, FeeRate, Badge } from '../components/ui';
import { TxRow } from '../components/TxRow';
import { InscriptionGrid } from '../components/Inscription';
import { useApi, useTitle } from '../lib/hooks';
import { useLive } from '../lib/live';
import type { Block, TxSummary, InscriptionCard } from '../lib/api';
import { bytes, dateTime, difficulty, num } from '../lib/format';

export function Blocks() {
  useTitle('Blocks');
  const { blockTick } = useLive();
  const [before, setBefore] = useState<number[]>([]);
  const cursor = before[before.length - 1];
  const { data, error, loading } = useApi<Block[]>(`/blocks?limit=25${cursor !== undefined ? `&before=${cursor}` : ''}`, [cursor === undefined ? blockTick : 0]);
  return (
    <Card title="Blocks">
      {error && <ErrorBox error={error} />}
      {loading && !data ? <Loading lines={8} /> : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Height</th><th>Hash</th><th>Mined</th><th className="r">Txs</th><th className="r">Size</th><th className="r">Median fee</th><th className="r">Fees</th><th className="r">Inscriptions</th></tr>
            </thead>
            <tbody>
              {data?.map((b) => (
                <tr key={b.hash}>
                  <td><Link to={`/block/${b.height}`}>{b.height.toLocaleString()}</Link></td>
                  <td><Hash value={b.hash} to={`/block/${b.hash}`} shorten={6} copy={false} /></td>
                  <td className="muted"><TimeAgo time={b.time} /></td>
                  <td className="r">{b.txCount.toLocaleString()}</td>
                  <td className="r">{bytes(b.size)}</td>
                  <td className="r">{b.feeRange ? <FeeRate rate={b.feeRange.median} /> : <span className="dim">–</span>}</td>
                  <td className="r"><Amount boosts={b.fees} unit={false} /></td>
                  <td className="r">{b.inscriptionCount ? <Badge tone="red">◈ {b.inscriptionCount}</Badge> : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager
        page={before.length}
        hasNext={!!data && data.length === 25 && data[data.length - 1].height > 0}
        onPage={(p) => {
          if (p === 0) setBefore([]);
          else if (p < before.length) setBefore(before.slice(0, p));
          else if (data?.length) setBefore([...before, data[data.length - 1].height]);
        }}
      />
    </Card>
  );
}

export function BlockPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { blockTick } = useLive();
  const [page, setPage] = useState(0);
  const [tab, setTab] = useState<'txs' | 'inscriptions'>('txs');
  const block = useApi<Block>(`/block/${id}`, [blockTick]);
  const txs = useApi<{ total: number; txs: TxSummary[] }>(block.data ? `/block/${block.data.hash}/txs?page=${page}&limit=25` : null);
  const ins = useApi<InscriptionCard[]>(block.data && tab === 'inscriptions' ? `/block/${block.data.height}/inscriptions` : null);
  const b = block.data;
  useTitle(b ? `Block ${b.height.toLocaleString()}` : 'Block');
  useEffect(() => {
    setPage(0);
    setTab('txs');
  }, [id]);

  if (block.error) return <ErrorBox error={block.error} />;
  if (!b) return <Card><Loading lines={6} /></Card>;

  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">Block</span>
          <h1>{b.height.toLocaleString()}</h1>
          <Hash value={b.hash} />
        </div>
        <div className="nav-arrows">
          <button className="btn sm" disabled={!b.previousHash} onClick={() => navigate(`/block/${b.height - 1}`)}>‹ {b.height > 0 ? (b.height - 1).toLocaleString() : ''}</button>
          <button className="btn sm" disabled={!b.nextHash} onClick={() => navigate(`/block/${b.height + 1}`)}>{(b.height + 1).toLocaleString()} ›</button>
        </div>
      </div>
      <div className="grid grid-2">
        <Card title="Summary">
          <KV rows={[
            ['Mined', <span key="t">{dateTime(b.time)} (<TimeAgo time={b.time} />)</span>],
            ['Confirmations', num(b.confirmations)],
            ['Transactions', num(b.txCount)],
            ['Size', `${bytes(b.size)} · ${(b.weight / 1000).toFixed(1)} kWU`],
            ['Median fee rate', b.feeRange ? <FeeRate key="f" rate={b.feeRange.median} /> : '–'],
            ['Fee span', b.feeRange ? `${b.feeRange.min.toFixed(2)} - ${b.feeRange.max.toFixed(2)} boost/vB` : '–'],
            ['Total fees', <Amount key="fees" boosts={b.fees} />],
            ['Subsidy + fees', <Amount key="r" boosts={b.subsidy + b.fees} />],
            ['Miner tag', b.coinbaseTag ? <span className="mono" key="c">{b.coinbaseTag}</span> : <span className="dim" key="c">none</span>],
          ]} />
        </Card>
        <Card title="Details">
          <KV rows={[
            ['Difficulty', difficulty(b.difficulty)],
            ['Bits', <span className="mono" key="b">{b.bits}</span>],
            ['Nonce', <span className="mono" key="n">{b.nonce}</span>],
            ['Version', <span className="mono" key="v">0x{b.version.toString(16)}</span>],
            ['Merkle root', <Hash key="m" value={b.merkleRoot} shorten={10} />],
            ['Previous block', b.previousHash ? <Hash key="p" value={b.previousHash} to={`/block/${b.previousHash}`} shorten={10} /> : 'genesis'],
            ['First boost', <Link key="s" to={`/boost/${b.firstSat}`} className="mono">{b.firstSat.toLocaleString()}</Link>],
            ['Inscriptions', num(b.inscriptionCount)],
            ['Runestones', num(b.runestoneCount)],
          ]} />
        </Card>
      </div>
      <Card>
        <div className="tabs">
          <button className={tab === 'txs' ? 'active' : ''} onClick={() => setTab('txs')}>Transactions<span className="count">{num(b.txCount)}</span></button>
          <button className={tab === 'inscriptions' ? 'active' : ''} onClick={() => setTab('inscriptions')}>Inscriptions<span className="count">{num(b.inscriptionCount)}</span></button>
        </div>
        {tab === 'txs' && (
          <>
            {txs.error && <ErrorBox error={txs.error} />}
            {!txs.data ? <Loading lines={6} /> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {txs.data.txs.map((t) => <TxRow key={t.txid} tx={t} />)}
              </div>
            )}
            <Pager page={page} total={b.txCount} perPage={25} hasNext={(page + 1) * 25 < b.txCount} onPage={setPage} />
          </>
        )}
        {tab === 'inscriptions' && (ins.data ? <InscriptionGrid items={ins.data} /> : <Loading />)}
      </Card>
    </>
  );
}
