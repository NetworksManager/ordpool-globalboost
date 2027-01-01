import { useEffect, useState, type ReactNode } from 'react';
import { MarketLine } from './Market';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { Card, ErrorBox, Hash, KV, Loading, Badge, Amount, Boosts, TimeAgo, AddressLink, Copy } from '../components/ui';
import { InscriptionGrid, InscriptionMedia, Brc20Badge } from '../components/Inscription';
import { Charms, EventView } from '../components/News';
import { useApi, useTitle } from '../lib/hooks';
import { useLive } from '../lib/live';
import { contentUrl, type Brc20, type Charm, type ContentKind, type InscriptionCard, type NewsEvent } from '../lib/api';
import { bytes, dateTime, num } from '../lib/format';
import { exploreUrl, newsUrl, metaprotocolFamily, ordInscriptionUrl } from '../lib/links';
import { BurnerLink } from '../components/Burner';
import { useBurner } from '../lib/site';
import { linkOrNull } from '../lib/burner';

export interface InscriptionDetail {
  id: string;
  number: number;
  contentType: string | null;
  contentEncoding: string | null;
  contentLength: number;
  kind: ContentKind;
  contentAvailable: boolean;
  contentTruncated: boolean;
  genesis: { txid: string; height: number; time: number; fee: number; input: number };
  location: { txid: string; vout: number; offset: number; satpoint: string } | null;
  lost: boolean;
  address: string | null;
  outputValue: number | null;
  /** The boost number (ord's field name). */
  sat: number | null;
  satInfo: { sat: number; height: number; offset: number; decimal: string; rarity: string; percentile: string } | null;
  ordNumber?: number | null;
  curse?: string | null;
  charms?: Charm[];
  teleburn?: { ethereum: string | null };
  metaprotocol: string | null;
  metadataHex: string | null;
  metadataBytes?: number;
  metadata?: unknown;
  metadataError?: string | null;
  title?: string | null;
  date?: string | null;
  categories?: string[];
  locations?: string[];
  tags?: string[];
  isNews?: boolean;
  burned?: boolean;
  delegatedBy?: number;
  parents: { id: string; number: number | null }[];
  children: { id: string; number: number }[];
  delegate: string | null;
  pointer: string | null;
  rune: string | null;
  flags: string[];
  brc20: Brc20 | null;
  transferCount: number;
  confirmations: number | null;
  previous: string | null;
  next: string | null;
}

interface Transfer {
  kind: 'genesis' | 'transfer';
  txid: string | null;
  height: number;
  time: number;
  satpoint: string | null;
  address: string | null;
  value: number | null;
  lost: boolean;
}

interface RelatedGroup { total: number; inscriptions: InscriptionCard[] }
interface Related {
  sameMetaprotocol: RelatedGroup | null;
  sameFamily: (RelatedGroup & { family: string }) | null;
  sameCategory: (RelatedGroup & { category: string }) | null;
  sameOwner: RelatedGroup | null;
  siblings: RelatedGroup | null;
  delegatedBy: RelatedGroup;
  sameTransaction: RelatedGroup;
  news: { previous: { id: string; number: number } | null; next: { id: string; number: number } | null } | null;
  metaprotocolNeighbours: { previous: { id: string; number: number } | null; next: { id: string; number: number } | null } | null;
}

export const RARITY_TONE: Record<string, 'green' | 'navy' | 'amber' | 'purple' | 'red' | ''> = {
  uncommon: 'green', rare: 'navy', epic: 'purple', legendary: 'amber', mythic: 'red', common: '',
};

const CURSE_TEXT: Record<string, string> = {
  duplicate_field: 'a field appears more than once (metadata over 520 bytes, or more than one parent)',
  incomplete_field: 'the envelope ends in the middle of a field',
  unrecognized_even_field: 'it uses a field ord does not know (even tag)',
  not_in_first_input: 'its envelope is not in the first input',
  not_at_offset_zero: 'it is not the first envelope in its input',
  pointer: 'it sets a pointer',
  pushnum: 'a field is written with a number opcode',
  reinscription: 'another inscription was already on this boost',
};

const TEXTUAL = new Set<ContentKind>(['text', 'json', 'html', 'svg']);
const RAW_LIMIT = 1_000_000;

type Tab = 'rendered' | 'raw' | 'metadata' | 'events' | 'json';

function isEventList(m: unknown): NewsEvent[] {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return [];
  const ev = (m as Record<string, unknown>).events;
  if (!Array.isArray(ev)) return [];
  const s = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : null);
  return ev.filter((e) => e && typeof e === 'object').map((e) => {
    const o = e as Record<string, unknown>;
    const link = s(o.link ?? o.url);
    return { title: s(o.title), category: s(o.category), location: s(o.location), summary: s(o.summary), date: s(o.date), link: link && /^https?:\/\//i.test(link) ? link : null, image: null };
  });
}

/** Raw bytes of the content: text when it is text, a hex dump otherwise. */
function RawContent({ d }: { d: InscriptionDetail }) {
  const [state, setState] = useState<{ text?: string; hex?: string; error?: string } | null>(null);
  const tooBig = d.contentLength > RAW_LIMIT;
  useEffect(() => {
    if (tooBig || !d.contentAvailable) return;
    const ctl = new AbortController();
    fetch(contentUrl(d.id), { signal: ctl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
        const buf = new Uint8Array(await r.arrayBuffer());
        if (TEXTUAL.has(d.kind)) setState({ text: new TextDecoder('utf-8', { fatal: false }).decode(buf) });
        else {
          const lines: string[] = [];
          const n = Math.min(buf.length, 4096);
          for (let i = 0; i < n; i += 16) {
            const row = buf.subarray(i, Math.min(i + 16, n));
            const hex = [...row].map((b) => b.toString(16).padStart(2, '0')).join(' ');
            const ascii = [...row].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
            lines.push(`${i.toString(16).padStart(6, '0')}  ${hex.padEnd(47)}  ${ascii}`);
          }
          if (buf.length > n) lines.push(`… ${(buf.length - n).toLocaleString()} more bytes`);
          setState({ hex: lines.join('\n') });
        }
      })
      .catch((e: Error) => { if (e.name !== 'AbortError') setState({ error: e.message }); });
    return () => ctl.abort();
  }, [d.id, d.kind, tooBig, d.contentAvailable]);
  if (!d.contentAvailable) return <div className="center-msg">This inscription has no content stored here.</div>;
  if (tooBig) return <div className="notice">The content is {bytes(d.contentLength)}, too large to show as text here. <a href={contentUrl(d.id)} target="_blank" rel="noopener">Open it</a> instead.</div>;
  if (!state) return <Loading lines={6} />;
  if (state.error) return <ErrorBox error={state.error} />;
  return (
    <div>
      <div className="row small" style={{ marginBottom: 8 }}>
        <span className="muted">{d.contentType ?? 'no content type'}{d.contentEncoding ? ` · ${d.contentEncoding} (decoded by your browser)` : ''} · {bytes(d.contentLength)}</span>
        <span className="spacer" />
        {state.text !== undefined && <Copy text={state.text} />}
      </div>
      <pre className="raw-view">{state.text ?? state.hex}</pre>
    </div>
  );
}

function JsonView({ value }: { value: unknown }) {
  const text = JSON.stringify(value, null, 2);
  return (
    <div>
      <div className="row small" style={{ marginBottom: 8 }}><span className="spacer" /><Copy text={text} /></div>
      <pre className="raw-view json">{text}</pre>
    </div>
  );
}

function LinkChips({ values, to, prefix = '' }: { values: string[] | undefined; to: (v: string) => string; prefix?: string }) {
  if (!values?.length) return <span className="dim">–</span>;
  return <span className="chip-line">{values.map((v) => <Link key={v} to={to(v)} className="tag">{prefix}{v}</Link>)}</span>;
}

function dayOf(unix: number): string {
  return new Date(unix * 1000).toISOString().slice(0, 10);
}

function RelatedSection({ title, group, more }: { title: ReactNode; group: RelatedGroup | null | undefined; more: string }) {
  if (!group || group.total === 0) return null;
  return (
    <div className="related">
      <div className="row" style={{ marginBottom: 10 }}>
        <h3>{title} <span className="dim small">{num(group.total)}</span></h3>
        <span className="spacer" />
        {group.total > group.inscriptions.length && <Link to={more} className="small">See all ›</Link>}
      </div>
      <InscriptionGrid items={group.inscriptions} small />
    </div>
  );
}

export function InscriptionPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const burner = useBurner();
  const { blockTick } = useLive();
  const { data: d, error } = useApi<InscriptionDetail>(`/inscription/${encodeURIComponent(id)}`, [blockTick]);
  const transfers = useApi<Transfer[]>(d ? `/inscription/${d.id}/transfers` : null, [blockTick]);
  const related = useApi<Related>(d ? `/inscription/${d.id}/related` : null, [blockTick]);
  const [tab, setTab] = useState<Tab>('rendered');
  useEffect(() => setTab('rendered'), [id]);
  useTitle(d ? `${d.title ? `${d.title} · ` : ''}Inscription #${d.number.toLocaleString()}` : 'Inscription');

  if (error && /^[0-9a-f]{64}i\d+$/i.test(id) && /not found/i.test(error)) return <PendingInscription id={id.toLowerCase()} />;
  if (error) return <ErrorBox error={error} />;
  if (!d) return <Card><Loading lines={8} /></Card>;

  const events = isEventList(d.metadata);
  const family = metaprotocolFamily(d.metaprotocol);
  const boost = d.sat;
  const boostpoint = d.location?.satpoint ?? null;
  const r = related.data;
  const tabs: [Tab, string][] = [
    ['rendered', 'Rendered'],
    ['raw', 'Raw content'],
    ...(d.metadataHex ? [['metadata', 'Metadata JSON'] as [Tab, string]] : []),
    ...(events.length ? [['events', `Events (${events.length})`] as [Tab, string]] : []),
    ['json', 'All fields (JSON)'],
  ];

  const rows: [ReactNode, ReactNode][] = [
    ['Id', <Hash key="id" value={d.id} shorten={10} />],
    ['Number', <span key="n">#{d.number.toLocaleString()}</span>],
    ...(d.ordNumber !== null && d.ordNumber !== undefined ? [[
      'ord number',
      <a key="on" href={ordInscriptionUrl(d.id)} target="_blank" rel="noopener" title="As numbered by ord-globalboost">{d.ordNumber.toLocaleString()} ↗</a>,
    ] as [ReactNode, ReactNode]] : []),
    ['Charms', d.charms?.length ? <Charms key="c" charms={d.charms} withNames /> : <span key="c" className="dim">none</span>],
    ...(d.curse ? [['Cursed because', <span key="cu" className="small">{CURSE_TEXT[d.curse] ?? d.curse}</span>] as [ReactNode, ReactNode]] : []),
    ['Owner', d.address ? <AddressLink key="o" address={d.address} shorten={12} /> : d.lost ? 'nobody (lost to fees)' : '–'],
    ['Output value', <span key="v"><Amount boosts={d.outputValue} /> {d.outputValue !== null && <span className="dim small">({d.outputValue.toLocaleString()} boosts)</span>}</span>],
    ['Location', d.location ? <Link key="l" to={`/tx/${d.location.txid}`} className="mono">{d.location.txid.slice(0, 10)}…:{d.location.vout}</Link> : '–'],
    ['Offset', d.location ? d.location.offset.toLocaleString() : '–'],
    ['Boost point', boostpoint ? <Hash key="bp" value={boostpoint} shorten={8} /> : '–'],
    ['Boost', boost !== null && boost !== undefined ? <Link key="s" to={`/boost/${boost}`} className="mono">{boost.toLocaleString()}</Link> : <span key="s" className="dim">not computed yet</span>],
    ['Boost (decimal)', d.satInfo ? <span key="sd" className="mono">{d.satInfo.decimal}</span> : '–'],
    ['Rarity', d.satInfo ? <Badge key="ra" tone={RARITY_TONE[d.satInfo.rarity]}>{d.satInfo.rarity}</Badge> : '–'],
    ['Content type', d.contentType ? <Link key="ct" to={exploreUrl({ contentType: d.contentType.split(';')[0].trim() })} className="mono small">{d.contentType}</Link> : <span key="ct" className="dim">none</span>],
    ['Content length', bytes(d.contentLength)],
    ...(d.contentEncoding ? [['Content encoding', d.contentEncoding] as [ReactNode, ReactNode]] : []),
    ['Metaprotocol', d.metaprotocol ? (
      <span key="mp" className="chip-line">
        <Link to={exploreUrl({ metaprotocol: d.metaprotocol })}>{d.metaprotocol}</Link>
        {family && <Link to={exploreUrl({ metaprotocolContains: family })} className="tag">all “{family}”</Link>}
      </span>
    ) : <span key="mp" className="dim">none</span>],
    ...(d.title ? [['Title', <Link key="ti" to={exploreUrl({ title: d.title })}>{d.title}</Link>] as [ReactNode, ReactNode]] : []),
    ...(d.date ? [['Date', <Link key="da" to={exploreUrl({ dateFrom: d.date, dateTo: d.date })}>{d.date}</Link>] as [ReactNode, ReactNode]] : []),
    ...(d.categories?.length ? [['Categories', <LinkChips key="ca" values={d.categories} to={(v) => exploreUrl({ category: v })} />] as [ReactNode, ReactNode]] : []),
    ...(d.locations?.length ? [['Places', <LinkChips key="lo" values={d.locations} to={(v) => exploreUrl({ location: v })} prefix="📍 " />] as [ReactNode, ReactNode]] : []),
    ...(d.tags?.length ? [['Tags', <LinkChips key="tg" values={d.tags} to={(v) => exploreUrl({ tag: v })} />] as [ReactNode, ReactNode]] : []),
    ...(d.metadataHex ? [['Metadata size', <span key="ms">{bytes(d.metadataBytes ?? d.metadataHex.length / 2)}{d.metadataError ? <span className="red"> · not valid CBOR ({d.metadataError})</span> : ''}</span>] as [ReactNode, ReactNode]] : []),
    ['Inscribed', <span key="c"><Link to={exploreUrl({ from: dayOf(d.genesis.time), to: dayOf(d.genesis.time) })}>{dateTime(d.genesis.time)}</Link> (<TimeAgo time={d.genesis.time} />)</span>],
    ['Genesis block', <span key="gb"><Link to={`/block/${d.genesis.height}`}>{d.genesis.height.toLocaleString()}</Link> · <Link to={exploreUrl({ heightFrom: String(d.genesis.height), heightTo: String(d.genesis.height) })} className="small">inscriptions in it</Link></span>],
    ['Genesis transaction', <Hash key="gt" value={d.genesis.txid} to={`/tx/${d.genesis.txid}`} shorten={10} />],
    ['Genesis fee', <span key="gf"><Boosts value={d.genesis.fee} /></span>],
    ['Genesis input', d.genesis.input],
    ['Transfers', num(d.transferCount)],
    ['Confirmations', d.confirmations !== null ? num(d.confirmations) : '–'],
    ...(d.parents.length ? [['Parents', <span key="p" className="chip-line">{d.parents.map((p) => <Link key={p.id} to={`/inscription/${p.id}`} className="badge navy">{p.number !== null ? `#${p.number}` : p.id.slice(0, 8)}</Link>)}</span>] as [ReactNode, ReactNode]] : []),
    ...(d.children.length ? [['Children', <Link key="ch" to={exploreUrl({ parent: d.id })}>{num(d.children.length)} {d.children.length === 1 ? 'child' : 'children'} ›</Link>] as [ReactNode, ReactNode]] : []),
    ...(d.delegate ? [['Delegate', <span key="dl"><Link to={`/inscription/${d.delegate}`} className="mono">{d.delegate.slice(0, 12)}…</Link> · <Link to={exploreUrl({ delegate: d.delegate })} className="small">others delegating to it</Link></span>] as [ReactNode, ReactNode]] : []),
    ...(d.delegatedBy ? [['Delegated by', <Link key="db" to={exploreUrl({ delegate: d.id })}>{num(d.delegatedBy)} inscriptions ›</Link>] as [ReactNode, ReactNode]] : []),
    ...(d.pointer ? [['Pointer', d.pointer] as [ReactNode, ReactNode]] : []),
    ...(d.rune ? [['Rune', <Link key="ru" to={`/rune/${d.rune}`}>{d.rune}</Link>] as [ReactNode, ReactNode]] : []),
    ...(d.flags.length ? [['Envelope flags', <span key="fl" className="mono small">{d.flags.join(', ')}</span>] as [ReactNode, ReactNode]] : []),
    ...(d.teleburn?.ethereum ? [['Ethereum teleburn', <Hash key="tb" value={d.teleburn.ethereum} shorten={8} />] as [ReactNode, ReactNode]] : []),
  ];

  const inBurner = linkOrNull(() => burner.inscription(d.id));

  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">{d.isNews ? 'News inscription' : 'Inscription'}</span>
          <h1>
            #{d.number.toLocaleString()}
            {d.ordNumber !== null && d.ordNumber !== undefined && d.ordNumber !== d.number && (
              <a className="ord-pill" href={ordInscriptionUrl(d.id)} target="_blank" rel="noopener" title="Number on ord-globalboost">ord {d.ordNumber.toLocaleString()} ↗</a>
            )}
          </h1>
          {d.title && <div className="ins-headline">{d.title}{d.date && <span className="dim"> · {d.date}</span>}</div>}
          <div className="row">
            <Charms charms={d.charms} withNames />
            {d.brc20 && <Brc20Badge op={d.brc20} />}
            {!d.lost && <MarketLine id={d.id} />}
            {d.isNews && <Link to="/news" className="badge red">📰 news feed</Link>}
            {d.metaprotocol && <Link to={exploreUrl({ metaprotocol: d.metaprotocol })} className="badge purple">{d.metaprotocol}</Link>}
            {d.satInfo && d.satInfo.rarity !== 'common' && <Badge tone={RARITY_TONE[d.satInfo.rarity]}>{d.satInfo.rarity} boost</Badge>}
            {d.burned && <Badge tone="red">burned</Badge>}
            {d.delegate && <Badge tone="navy">delegate</Badge>}
            {d.children.length > 0 && <Link to={exploreUrl({ parent: d.id })} className="badge green">{d.children.length} children</Link>}
          </div>
        </div>
        <div className="nav-arrows" style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
          <div className="row">
            <button className="btn sm" disabled={!d.previous} onClick={() => navigate(`/inscription/${d.previous}`)}>‹ #{(d.number - 1).toLocaleString()}</button>
            <button className="btn sm" disabled={!d.next} onClick={() => navigate(`/inscription/${d.next}`)}>#{(d.number + 1).toLocaleString()} ›</button>
          </div>
          {r?.news && (
            <div className="row small">
              <span className="dim">News:</span>
              {r.news.previous ? <Link to={`/inscription/${r.news.previous.id}`}>‹ earlier</Link> : <span className="dim">‹ earlier</span>}
              {r.news.next ? <Link to={`/inscription/${r.news.next.id}`}>later ›</Link> : <span className="dim">later ›</span>}
            </div>
          )}
          {!r?.news && r?.metaprotocolNeighbours && (r.metaprotocolNeighbours.previous || r.metaprotocolNeighbours.next) && (
            <div className="row small">
              <span className="dim">Same metaprotocol:</span>
              {r.metaprotocolNeighbours.previous ? <Link to={`/inscription/${r.metaprotocolNeighbours.previous.id}`}>‹ #{r.metaprotocolNeighbours.previous.number}</Link> : null}
              {r.metaprotocolNeighbours.next ? <Link to={`/inscription/${r.metaprotocolNeighbours.next.id}`}>#{r.metaprotocolNeighbours.next.number} ›</Link> : null}
            </div>
          )}
        </div>
      </div>

      <div className="row action-row">
        <a className="btn sm" href={contentUrl(d.id)} target="_blank" rel="noopener">Open content</a>
        <Link className="btn sm" to={`/inscribe?from=${d.id}`}>Inscribe similar</Link>
        <Link className="btn sm" to="/inscribe">Create new</Link>
        <a className="btn sm" href={ordInscriptionUrl(d.id)} target="_blank" rel="noopener">View on ord explorer ↗</a>
        {!d.lost && inBurner && <BurnerLink to={inBurner} className="btn sm" title="Opens this inscription in GlobalBoost Burner. If your burner holds it, Sell and Send are there.">Open in Burner</BurnerLink>}
        {d.isNews && <Link className="btn sm" to="/news">Live news feed</Link>}
      </div>

      <div className="grid grid-2">
        <Card className="content-card">
          <div className="tabs" role="tablist">
            {tabs.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>
          {tab === 'rendered' && (
            <>
              <div className="ins-viewer">
                {d.contentAvailable ? <InscriptionMedia id={d.id} kind={d.kind} mode="full" title={d.title ?? undefined} /> : <div className="center-msg">{d.contentTruncated ? 'Content too large to store in this explorer.' : 'This inscription has no content.'}</div>}
              </div>
              <div className="row small" style={{ marginTop: 10 }}>
                <a className="btn sm" href={contentUrl(d.id)} target="_blank" rel="noopener">Open content</a>
                <span className="muted">{d.contentType ?? 'no content type'}{d.contentEncoding ? ` · ${d.contentEncoding}` : ''} · {bytes(d.contentLength)}</span>
              </div>
            </>
          )}
          {tab === 'raw' && <RawContent d={d} />}
          {tab === 'metadata' && (
            <div>
              {d.metadataError && <div className="notice error" style={{ marginBottom: 10 }}>The metadata is not valid CBOR: {d.metadataError}. The raw bytes are below.</div>}
              {d.metadata !== null && d.metadata !== undefined && <JsonView value={d.metadata} />}
              <details style={{ marginTop: 10 }}>
                <summary className="small muted">Raw CBOR ({bytes(d.metadataBytes ?? 0)})</summary>
                <pre className="raw-view small break">{d.metadataHex}</pre>
              </details>
              {(d.metadataBytes ?? 0) > 520 && <p className="small dim">Over 520 bytes, the metadata is split across repeated tags, which ord-globalboost counts as a duplicate field (cursed until the jubilee). Ordpool reads it the same either way.</p>}
            </div>
          )}
          {tab === 'events' && <ul className="news-events">{events.map((e, i) => <EventView key={i} e={e} />)}</ul>}
          {tab === 'json' && <JsonView value={d} />}
        </Card>
        <Card title="Details">
          <KV rows={rows} />
        </Card>
      </div>

      {events.length > 0 && tab !== 'events' && (
        <Card title={<>Events <span className="dim small">{events.length}</span></>} more={<Link to={newsUrl({})}>Live news feed ›</Link>}>
          <ul className="news-events cols">{events.map((e, i) => <EventView key={i} e={e} />)}</ul>
        </Card>
      )}

      {d.children.length > 0 && (
        <Card title={`Children (${d.children.length})`} more={<Link to={exploreUrl({ parent: d.id })}>Browse ›</Link>}>
          <div className="row">{d.children.map((c) => <Link key={c.id} to={`/inscription/${c.id}`} className="badge green">#{c.number}</Link>)}</div>
        </Card>
      )}

      {r && (
        <Card title="Related inscriptions">
          <RelatedSection title={<>Same metaprotocol</>} group={r.sameMetaprotocol} more={exploreUrl({ metaprotocol: d.metaprotocol })} />
          <RelatedSection title={<>Metaprotocol family: “{r.sameFamily?.family}”</>} group={r.sameFamily} more={exploreUrl({ metaprotocolContains: r.sameFamily?.family })} />
          <RelatedSection title={<>Category: {r.sameCategory?.category}</>} group={r.sameCategory} more={exploreUrl({ category: r.sameCategory?.category })} />
          <RelatedSection title="Siblings (same parent)" group={r.siblings} more={exploreUrl({ parent: d.parents[0]?.id })} />
          <RelatedSection title="Delegating to this one" group={r.delegatedBy} more={exploreUrl({ delegate: d.id })} />
          <RelatedSection title="Same transaction" group={r.sameTransaction} more={`/tx/${d.genesis.txid}`} />
          <RelatedSection title="Same owner" group={r.sameOwner} more={d.address ? `/address/${d.address}` : '/explore'} />
          {[r.sameMetaprotocol, r.sameFamily, r.sameCategory, r.siblings, r.delegatedBy, r.sameTransaction, r.sameOwner].every((g) => !g || g.total === 0) && <div className="small dim">Nothing related yet.</div>}
        </Card>
      )}

      <Card title="History">
        {!transfers.data ? <Loading /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Event</th><th>Block</th><th>Boost point</th><th>To</th><th className="r">Value</th><th className="r">When</th></tr></thead>
              <tbody>
                {transfers.data.map((t, i) => (
                  <tr key={i}>
                    <td>{t.kind === 'genesis' ? <Badge tone="red">inscribed</Badge> : t.lost ? <Badge tone="amber">lost</Badge> : <Badge>transferred</Badge>}</td>
                    <td><Link to={`/block/${t.height}`}>{t.height.toLocaleString()}</Link></td>
                    <td>{t.satpoint ? <Link to={`/tx/${t.satpoint.split(':')[0]}`} className="mono">{t.satpoint.slice(0, 12)}…:{t.satpoint.split(':').slice(1).join(':')}</Link> : '–'}</td>
                    <td>{t.address ? <AddressLink address={t.address} shorten={10} /> : <span className="dim">fees</span>}</td>
                    <td className="r">{t.value !== null ? <Boosts value={t.value} /> : '–'}</td>
                    <td className="r muted"><TimeAgo time={t.time} /></td>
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

/** An inscription whose reveal is still in the mempool: its content is served already, its number comes with the block. */
function PendingInscription({ id }: { id: string }) {
  const txid = id.slice(0, 64);
  const [state, setState] = useState<'checking' | 'pending' | 'missing'>('checking');
  useEffect(() => {
    let live = true;
    fetch(contentUrl(id), { method: 'HEAD' })
      .then((r) => live && setState(r.ok ? 'pending' : 'missing'))
      .catch(() => live && setState('missing'));
    return () => { live = false; };
  }, [id]);
  if (state === 'checking') return <Card><Loading lines={4} /></Card>;
  if (state === 'missing') return <ErrorBox error="Inscription not found. If it was just broadcast, it may not have reached this explorer's node yet." />;
  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">Inscription</span>
          <h1>Waiting for a block</h1>
          <div className="row"><Badge tone="amber">in the mempool</Badge></div>
        </div>
      </div>
      <div className="grid grid-2">
        <Card>
          <div className="ins-viewer"><iframe src={contentUrl(id)} sandbox="allow-scripts" title="Content of the unconfirmed inscription" /></div>
        </Card>
        <Card title="Details">
          <KV rows={[
            ['Id', <Hash key="id" value={id} shorten={10} />],
            ['Reveal transaction', <Hash key="tx" value={txid} to={`/tx/${txid}`} shorten={10} />],
            ['Number', <span key="n" className="dim">given when the reveal confirms</span>],
          ]} />
          <p className="small muted" style={{ marginBottom: 0 }}>This page fills in by itself once the transaction is in a block.</p>
        </Card>
      </div>
    </>
  );
}

export function BoostPage() {
  const { boost = '' } = useParams();
  const { data, error } = useApi<{ sat: number; height: number; offset: number; decimal: string; rarity: string; blockHash: string; blockTime: number; percentile: string; inscriptions: { id: string; number: number }[] }>(`/boost/${encodeURIComponent(boost)}`);
  useTitle(`Boost ${boost}`);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Card><Loading /></Card>;
  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">Boost</span>
          <h1 className="mono">{data.sat.toLocaleString()}</h1>
          <div className="row"><Badge tone={RARITY_TONE[data.rarity]}>{data.rarity}</Badge></div>
        </div>
      </div>
      <Card title="Ordinal details">
        <KV rows={[
          ['Decimal', <span key="d" className="mono">{data.decimal}</span>],
          ['Mined in block', <Link key="b" to={`/block/${data.height}`}>{data.height.toLocaleString()}</Link>],
          ['Offset in block subsidy', data.offset.toLocaleString()],
          ['Mined', dateTime(data.blockTime)],
          ['Percentile of issued supply', data.percentile],
          ['Inscriptions on this boost', data.inscriptions.length ? <span key="i">{data.inscriptions.map((i) => <Link key={i.id} to={`/inscription/${i.id}`} className="badge red" style={{ marginLeft: 4 }}>#{i.number}</Link>)}</span> : 'none known'],
        ]} />
        <p className="small dim" style={{ marginBottom: 0 }}>
          A boost is the smallest unit of BSTY (1 BSTY = 100,000,000 boosts); ord calls it a sat. Boost numbers follow ord&apos;s first-in-first-out rules with GlobalBoost&apos;s
          block subsidy (347 BSTY per block until height 17,291, then 50 BSTY halving every 240,000 blocks). ord&apos;s recursive endpoint keeps its name: <code>/r/sat/{data.sat}</code>.
        </p>
      </Card>
    </>
  );
}
