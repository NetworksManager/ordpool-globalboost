import { Link, useParams } from 'react-router-dom';
import { Card, ErrorBox, Hash, KV, Loading, Amount, FeeRate, Badge, TimeAgo, AddressLink } from '../components/ui';
import { InscriptionMedia, Brc20Badge } from '../components/Inscription';
import { TxBadges } from '../components/TxRow';
import { useApi, useTitle } from '../lib/hooks';
import { useLive } from '../lib/live';
import { API_BASE, type Brc20, type ContentKind } from '../lib/api';
import { addressTypeName, bytes, dateTime, num } from '../lib/format';

interface Envelope {
  id: string;
  number: number | null;
  input: number;
  contentType: string | null;
  contentEncoding: string | null;
  contentLength: number;
  kind: ContentKind;
  pointer: string | null;
  parents: string[];
  delegate: string | null;
  metaprotocol: string | null;
  hasMetadata: boolean;
  brc20: Brc20 | null;
  flags: string[];
  textPreview: string | null;
  confirmed: boolean;
}

interface TxDetail {
  txid: string;
  hash: string;
  version: number;
  locktime: number;
  size: number;
  vsize: number;
  weight: number;
  fee: number | null;
  feeRate: number | null;
  totalIn: number;
  totalOut: number;
  isCoinbase: boolean;
  rbf: boolean;
  status: { confirmed: true; blockHeight: number; blockHash: string; blockTime: number; confirmations: number } | { confirmed: false; firstSeen: number | null };
  vin: any[];
  vout: any[];
  inscriptions: Envelope[];
  inscriptionsMoved: { id: string; number: number }[];
  runestone: any;
  flags: number | null;
}

function Witness({ items }: { items: string[] }) {
  return (
    <ol style={{ margin: '6px 0 0', paddingLeft: 22 }} className="small">
      {items.map((w, i) => (
        <li key={i} className="mono break" style={{ marginBottom: 4 }}>
          {w.length === 0 ? <span className="dim">(empty)</span> : w.length > 400 ? `${w.slice(0, 400)}… (${w.length / 2} bytes)` : w}
        </li>
      ))}
    </ol>
  );
}

function InputItem({ v, envelopes }: { v: any; envelopes: Envelope[] }) {
  if (v.isCoinbase) {
    return (
      <div className="io-item">
        <div className="line"><span className="addr">Coinbase (newly created coins)</span></div>
        <div className="tiny dim">{v.coinbaseTag && <>tag: <span className="mono">{v.coinbaseTag}</span></>}</div>
        <details><summary>Coinbase data</summary><pre>{v.coinbase}</pre></details>
      </div>
    );
  }
  const p = v.prevout;
  return (
    <div className={`io-item ${v.inscriptions?.length ? 'highlight' : ''}`}>
      <div className="line">
        <span className="addr">{p ? <AddressLink address={p.address} /> : <span className="dim">unknown previous output</span>}</span>
        <span className="val">{p ? <Amount boosts={p.value} unit={false} /> : '–'}</span>
      </div>
      <div className="line tiny dim">
        <span>{p ? addressTypeName(p.type) : ''}</span>
        {v.witnessInfo && /^(taproot|p2wsh)/.test(v.witnessInfo.kind) && <Badge tone={v.witnessInfo.kind === 'taproot-script-path' ? 'red' : 'navy'}>{v.witnessInfo.kind.replace(/-/g, ' ')}</Badge>}
        <Link to={`/tx/${v.txid}`} className="dim">from {v.txid.slice(0, 10)}…:{v.vout}</Link>
      </div>
      {v.inscriptions?.length > 0 && (
        <div className="row tiny">reveals {v.inscriptions.map((id: string) => {
          const n = envelopes.find((e) => e.id === id)?.number;
          return <Link key={id} to={`/inscription/${id}`} className="badge red">◈ {n !== null && n !== undefined ? `#${n.toLocaleString()}` : 'new'}</Link>;
        })}</div>
      )}
      <details>
        <summary>Scripts and witness</summary>
        {v.scriptSig?.hex && <><div className="tiny dim" style={{ marginTop: 6 }}>scriptSig</div><pre>{v.scriptSig.asm || v.scriptSig.hex}</pre></>}
        {v.witness?.length > 0 && <><div className="tiny dim" style={{ marginTop: 6 }}>Witness ({v.witness.length} items)</div><Witness items={v.witness} /></>}
        {v.witnessInfo?.script && <><div className="tiny dim" style={{ marginTop: 6 }}>{v.witnessInfo.kind === 'p2wsh' ? 'Witness script' : 'Tapscript'}</div><pre>{v.witnessInfo.script.asm}</pre></>}
        {p && <><div className="tiny dim" style={{ marginTop: 6 }}>Previous output script</div><pre>{p.asm}</pre></>}
        <div className="tiny dim" style={{ marginTop: 6 }}>nSequence 0x{(v.sequence >>> 0).toString(16)}</div>
      </details>
    </div>
  );
}

function OutputItem({ o }: { o: any }) {
  return (
    <div className={`io-item ${o.inscriptions?.length ? 'highlight' : ''}`}>
      <div className="line">
        <span className="addr">{o.type === 'nulldata' ? <span className="mono">Message</span> : <AddressLink address={o.address} />}</span>
        <span className="val"><Amount boosts={o.value} unit={false} /></span>
      </div>
      <div className="line tiny dim">
        <span>#{o.n} · {addressTypeName(o.type)}</span>
        <span className="spacer" />
        {o.spent ? <Link to={`/tx/${o.spent.txid}`}>spent ›</Link> : o.type === 'nulldata' ? <span>unspendable</span> : <span className="green">unspent</span>}
      </div>
      {o.inscriptions?.length > 0 && (
        <div className="row tiny">holds {o.inscriptions.map((i: any) => <Link key={i.id} to={`/inscription/${i.id}`} className="badge red">◈ #{i.number}{i.offset ? ` @${i.offset}` : ''}</Link>)}</div>
      )}
      {o.message?.text && <p className="msg-text small" style={{ margin: '6px 0 0' }}>{o.message.text}</p>}
      <details>
        <summary>Script</summary>
        <pre>{o.asm}</pre>
      </details>
    </div>
  );
}

function EnvelopeCard({ e }: { e: Envelope }) {
  return (
    <div className="envelope">
      <div className="thumb">
        <div className="ins-media"><InscriptionMedia id={e.id} kind={e.kind} /></div>
      </div>
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="row">
          <Link to={`/inscription/${e.id}`}><strong>{e.number !== null ? `Inscription #${e.number.toLocaleString()}` : 'Unconfirmed inscription'}</strong></Link>
          {!e.confirmed && <Badge tone="amber">in mempool</Badge>}
          {e.brc20 && <Brc20Badge op={e.brc20} />}
          {e.metaprotocol && <Badge tone="purple">{e.metaprotocol}</Badge>}
        </div>
        <KV rows={[
          ['Content', <span key="c" className="mono">{e.contentType ?? (e.delegate ? 'delegated' : 'none')}{e.contentEncoding ? ` (${e.contentEncoding})` : ''}</span>],
          ['Size', bytes(e.contentLength)],
          ['Input', `#${e.input}`],
          ...(e.pointer ? [['Pointer', e.pointer] as [string, string]] : []),
          ...(e.parents.length ? [['Parent', <span key="p">{e.parents.map((p) => <Link key={p} to={`/inscription/${p}`} className="mono">{p.slice(0, 10)}…</Link>)}</span>] as [string, React.ReactNode]] : []),
          ...(e.delegate ? [['Delegate', <Link key="d" to={`/inscription/${e.delegate}`} className="mono">{e.delegate.slice(0, 10)}…</Link>] as [string, React.ReactNode]] : []),
        ]} />
        {e.textPreview && <pre className="text-preview">{e.textPreview}</pre>}
      </div>
    </div>
  );
}

export function TxPage() {
  const { txid = '' } = useParams();
  const { blockTick } = useLive();
  const { data: tx, error } = useApi<TxDetail>(`/tx/${txid}`, [blockTick]);
  useTitle(tx ? `Transaction ${tx.txid.slice(0, 12)}…` : 'Transaction');

  if (error) return <ErrorBox error={error} />;
  if (!tx) return <Card><Loading lines={8} /></Card>;
  const s = tx.status;

  return (
    <>
      <div className="page-head">
        <div className="title" style={{ flex: 1 }}>
          <span className="eyebrow">Transaction</span>
          <Hash value={tx.txid} />
          <div className="row">
            {s.confirmed ? <Badge tone="green">{num(s.confirmations)} confirmation{s.confirmations === 1 ? '' : 's'}</Badge> : <Badge tone="amber">Unconfirmed</Badge>}
            {tx.isCoinbase && <Badge tone="navy">coinbase</Badge>}
            <TxBadges flags={tx.flags ?? 0} inscriptions={tx.inscriptions.length} />
            {tx.flags === null && tx.inscriptions.length > 0 && <Badge tone="red">◈ {tx.inscriptions.length} inscription{tx.inscriptions.length > 1 ? 's' : ''}</Badge>}
            {tx.rbf && tx.flags === null && <Badge tone="amber">RBF</Badge>}
          </div>
        </div>
      </div>

      <div className="grid grid-2">
        <Card title="Summary">
          <KV rows={[
            ['Status', s.confirmed ? <span key="s">Block <Link to={`/block/${s.blockHeight}`}>{s.blockHeight.toLocaleString()}</Link></span> : <span key="s" className="amber">In the mempool</span>],
            ['Time', s.confirmed ? <span key="t">{dateTime(s.blockTime)} (<TimeAgo time={s.blockTime} />)</span> : s.firstSeen ? <span key="t">first seen <TimeAgo time={s.firstSeen} /></span> : '–'],
            ['Fee', tx.fee !== null ? <Amount key="f" boosts={tx.fee} /> : tx.isCoinbase ? 'none (coinbase)' : '–'],
            ['Fee rate', tx.feeRate !== null ? <FeeRate key="r" rate={tx.feeRate} /> : '–'],
            ['Total output', <Amount key="o" boosts={tx.totalOut} />],
          ]} />
        </Card>
        <Card title="Technical">
          <KV rows={[
            ['Size', `${num(tx.size)} B · ${num(tx.vsize)} vB · ${num(tx.weight)} WU`],
            ['Version', tx.version],
            ['Locktime', tx.locktime],
            ['Witness hash', <Hash key="w" value={tx.hash} shorten={10} />],
            ['Raw', <a key="raw" href={`${API_BASE}/api/v1/tx/${tx.txid}/hex`} target="_blank" rel="noopener">hex ›</a>],
          ]} />
        </Card>
      </div>

      {tx.inscriptions.length > 0 && (
        <Card title={`Inscriptions revealed (${tx.inscriptions.length})`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {tx.inscriptions.map((e) => <EnvelopeCard key={e.id} e={e} />)}
          </div>
        </Card>
      )}

      {tx.inscriptionsMoved.length > 0 && (
        <Card title="Inscriptions transferred">
          <div className="row">{tx.inscriptionsMoved.map((i) => <Link key={i.id} to={`/inscription/${i.id}`} className="badge red">◈ #{i.number}</Link>)}</div>
        </Card>
      )}

      {tx.runestone && (
        <Card title={<>Runestone {tx.runestone.cenotaph ? <Badge tone="red">cenotaph</Badge> : <Badge tone="purple">valid</Badge>}</>}>
          <KV rows={[
            ...(tx.runestone.etching ? [
              ['Etching', <strong key="e">{tx.runestone.etching.spacedRune ?? 'reserved name'} {tx.runestone.etching.symbol ?? ''}</strong>],
              ['Divisibility', tx.runestone.etching.divisibility ?? 0],
              ['Premine', tx.runestone.etching.premine ?? '0'],
              ...(tx.runestone.etching.terms ? [['Mint terms', `${tx.runestone.etching.terms.amount ?? '?'} per mint, cap ${tx.runestone.etching.terms.cap ?? 'none'}`]] : []),
            ] as [string, any][] : []),
            ...(tx.runestone.mint ? [['Mint', tx.runestone.mint] as [string, string]] : []),
            ...(tx.runestone.pointer !== undefined ? [['Pointer', `output #${tx.runestone.pointer}`] as [string, string]] : []),
            ['Edicts', tx.runestone.edicts.length ? tx.runestone.edicts.map((e: any) => `${e.amount} of ${e.id} → #${e.output}`).join(', ') : 'none'],
            ...(tx.runestone.cenotaph ? [['Problems', tx.runestone.cenotaphReasons.join(', ')] as [string, string]] : []),
          ]} />
        </Card>
      )}

      <Card title={`Inputs & outputs`} more={<span className="muted small">{tx.vin.length} in · {tx.vout.length} out</span>}>
        <div className="io">
          <div className="io-col">{tx.vin.map((v, i) => <InputItem key={i} v={v} envelopes={tx.inscriptions} />)}</div>
          <div className="io-arrow" aria-hidden="true">➜</div>
          <div className="io-col">{tx.vout.map((o) => <OutputItem key={o.n} o={o} />)}</div>
        </div>
      </Card>
    </>
  );
}
