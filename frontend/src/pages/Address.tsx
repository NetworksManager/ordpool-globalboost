import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Card, ErrorBox, Hash, Loading, Amount, Stat, Badge, Pager, TimeAgo } from '../components/ui';
import { TxRow } from '../components/TxRow';
import { InscriptionGrid } from '../components/Inscription';
import { useApi, useTitle } from '../lib/hooks';
import { useLive } from '../lib/live';
import { api, type TxSummary, type InscriptionCard } from '../lib/api';
import { bsty, num } from '../lib/format';

interface AddressInfo {
  address: string;
  type: string;
  typeName: string;
  received: number;
  sent: number;
  balance: number;
  txCount: number;
  firstHeight: number | null;
  lastHeight: number | null;
  utxoCount: number;
  inscriptionCount: number;
  mempool: { txCount: number; received: number; sent: number };
}

interface TxPage {
  mempool: { txid: string; received: number; sent: number; time: number }[];
  txs: TxSummary[];
  next: string | null;
}

interface Utxos {
  total: number;
  totalValue: number;
  utxos: { txid: string; vout: number; value: number; height: number; confirmations: number; coinbase: boolean; mature: boolean; inscriptions: { id: string; number: number; offset: number }[] }[];
}

function History({ address }: { address: string }) {
  const { blockTick, mempool } = useLive();
  const first = useApi<TxPage>(`/address/${address}/txs?limit=25`, [blockTick, mempool?.count]);
  const [more, setMore] = useState<TxSummary[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setMore([]);
    setNext(first.data?.next ?? null);
  }, [first.data]);

  if (first.error) return <ErrorBox error={first.error} />;
  if (!first.data) return <Loading lines={6} />;
  const all = [...first.data.txs, ...more];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {first.data.mempool.map((m) => (
        <div key={m.txid} className="tx-row">
          <div className="tx-row-head">
            <Hash value={m.txid} to={`/tx/${m.txid}`} />
            <Badge tone="amber">unconfirmed</Badge>
            <span className="spacer" />
            <Amount boosts={m.received - m.sent} signed />
          </div>
          <div className="small muted">seen <TimeAgo time={m.time} /></div>
        </div>
      ))}
      {all.length === 0 && first.data.mempool.length === 0 && <div className="center-msg">No transactions for this address yet.</div>}
      {all.map((t) => <TxRow key={t.txid} tx={t} highlight={address} />)}
      {next && (
        <div className="pager">
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const page = await api<TxPage>(`/address/${address}/txs?limit=25&before=${next}`);
                setMore((m) => [...m, ...page.txs]);
                setNext(page.next);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Loading…' : 'Load older transactions'}
          </button>
        </div>
      )}
    </div>
  );
}

function UtxoList({ address }: { address: string }) {
  const { blockTick } = useLive();
  const [page, setPage] = useState(0);
  const { data, error } = useApi<Utxos>(`/address/${address}/utxo?page=${page}&limit=50`, [blockTick]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading lines={5} />;
  if (data.total === 0) return <div className="center-msg">No unspent outputs.</div>;
  return (
    <>
      <div className="muted small" style={{ marginBottom: 10 }}>{num(data.total)} unspent outputs worth <Amount boosts={data.totalValue} /></div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Output</th><th className="r">Value</th><th className="r">Confirmations</th><th>Holds</th></tr></thead>
          <tbody>
            {data.utxos.map((u) => (
              <tr key={`${u.txid}:${u.vout}`}>
                <td><Link to={`/tx/${u.txid}`} className="mono">{u.txid.slice(0, 12)}…:{u.vout}</Link> {u.coinbase && <Badge tone={u.mature ? 'navy' : 'amber'}>{u.mature ? 'coinbase' : 'immature'}</Badge>}</td>
                <td className="r"><Amount boosts={u.value} /></td>
                <td className="r">{num(u.confirmations)}</td>
                <td>{u.inscriptions.length ? u.inscriptions.map((i) => <Link key={i.id} to={`/inscription/${i.id}`} className="badge red" style={{ marginRight: 4 }}>◈ #{i.number}</Link>) : <span className="dim">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={page} total={data.total} perPage={50} hasNext={(page + 1) * 50 < data.total} onPage={setPage} />
    </>
  );
}

function Inscriptions({ address }: { address: string }) {
  const [page, setPage] = useState(0);
  const { data, error } = useApi<InscriptionCard[]>(`/address/${address}/inscriptions?page=${page}&limit=48`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <InscriptionGrid items={data} />
      {(page > 0 || data.length === 48) && <Pager page={page} hasNext={data.length === 48} onPage={setPage} />}
    </>
  );
}

export function AddressPage() {
  const { address = '' } = useParams();
  const { blockTick, mempool } = useLive();
  const [tab, setTab] = useState<'txs' | 'utxo' | 'inscriptions'>('txs');
  const { data: a, error } = useApi<AddressInfo>(`/address/${address}`, [blockTick, mempool?.count]);
  useTitle(`Address ${address.slice(0, 12)}…`);
  useEffect(() => setTab('txs'), [address]);

  if (error) return <ErrorBox error={error} />;
  if (!a) return <Card><Loading lines={5} /></Card>;
  const pending = a.mempool.received - a.mempool.sent;

  return (
    <>
      <div className="page-head">
        <div className="title" style={{ flex: 1 }}>
          <span className="eyebrow">Address</span>
          <Hash value={a.address} />
          <div className="row"><Badge tone="navy">{a.typeName}</Badge>{a.inscriptionCount > 0 && <Badge tone="red">◈ {a.inscriptionCount} inscriptions</Badge>}</div>
        </div>
      </div>
      <div className="grid grid-4">
        <Stat label="Balance" value={<>{bsty(a.balance)} <span className="dim small">BSTY</span></>} sub={pending ? <span className={pending > 0 ? 'green' : 'red'}>{pending > 0 ? '+' : ''}{bsty(pending)} unconfirmed</span> : null} />
        <Stat label="Received" value={bsty(a.received)} sub={a.firstHeight !== null ? <>first seen in block <Link to={`/block/${a.firstHeight}`}>{a.firstHeight.toLocaleString()}</Link></> : null} />
        <Stat label="Sent" value={bsty(a.sent)} sub={a.lastHeight !== null ? <>last activity in block <Link to={`/block/${a.lastHeight}`}>{a.lastHeight.toLocaleString()}</Link></> : null} />
        <Stat label="Transactions" value={num(a.txCount + a.mempool.txCount)} sub={`${num(a.utxoCount)} unspent outputs`} />
      </div>
      <Card>
        <div className="tabs">
          <button className={tab === 'txs' ? 'active' : ''} onClick={() => setTab('txs')}>Transactions<span className="count">{num(a.txCount + a.mempool.txCount)}</span></button>
          <button className={tab === 'utxo' ? 'active' : ''} onClick={() => setTab('utxo')}>UTXOs<span className="count">{num(a.utxoCount)}</span></button>
          <button className={tab === 'inscriptions' ? 'active' : ''} onClick={() => setTab('inscriptions')}>Inscriptions<span className="count">{num(a.inscriptionCount)}</span></button>
        </div>
        {tab === 'txs' && <History address={a.address} />}
        {tab === 'utxo' && <UtxoList address={a.address} />}
        {tab === 'inscriptions' && <Inscriptions address={a.address} />}
      </Card>
    </>
  );
}
