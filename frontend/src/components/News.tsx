import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, TimeAgo, AddressLink } from './ui';
import { contentUrl, type Charm, type NewsEvent, type NewsItem, type OpReturnItem } from '../lib/api';
import { dateTime, bytes } from '../lib/format';
import { exploreUrl, newsUrl, metaprotocolFamily } from '../lib/links';

export function Charms({ charms, withNames = false }: { charms: Charm[] | undefined; withNames?: boolean }) {
  if (!charms?.length) return null;
  return (
    <span className="charms">
      {charms.map((c) => (
        <Link key={c.name} to={exploreUrl({ charm: c.name })} className="charm" title={`${c.name} (ord charm): show all`}>
          <span aria-hidden="true">{c.icon}</span>
          {withNames ? <span>{c.name}</span> : <span className="sr-only">{c.name}</span>}
        </Link>
      ))}
    </span>
  );
}

/** Inscription number, plus ord-globalboost's number when it differs. */
export function Numbers({ number, ordNumber }: { number: number | null; ordNumber: number | null | undefined }) {
  return (
    <span className="nowrap">
      {number !== null && <>#{number.toLocaleString()}</>}
      {ordNumber !== null && ordNumber !== undefined && ordNumber !== number && (
        <span className="dim" title="Number on ord-globalboost (ordinals.globalboost.info)"> · ord {ordNumber.toLocaleString()}</span>
      )}
    </span>
  );
}

function FilterChip({ to, children, title, tone = '' }: { to: string; children: React.ReactNode; title: string; tone?: string }) {
  return <Link to={to} className={`tag ${tone}`} title={title}>{children}</Link>;
}

export function EventView({ e, highlight, as: Tag = 'li' }: { e: NewsEvent; highlight?: { categories: string[]; locations: string[] }; as?: 'li' | 'div' }) {
  const dim = highlight && (highlight.categories.length || highlight.locations.length)
    && !(highlight.categories.every((c) => e.category?.includes(c)) && highlight.locations.every((l) => e.location?.includes(l)));
  return (
    <Tag className={`news-event ${dim ? 'faded' : ''}`}>
      <div className="row" style={{ gap: 6 }}>
        {e.category && <FilterChip to={newsUrl({ category: e.category })} title="All news in this category" tone="cat">{e.category}</FilterChip>}
        {e.location && <FilterChip to={newsUrl({ location: e.location })} title="All news from this place" tone="loc">📍 {e.location}</FilterChip>}
        {e.date && <span className="tiny dim">{e.date}</span>}
      </div>
      {e.title && <h4>{e.link ? <a href={e.link} target="_blank" rel="noopener nofollow ugc">{e.title}</a> : e.title}</h4>}
      {e.summary && <p>{e.summary}</p>}
    </Tag>
  );
}

export function NewsCard({ item, filters, flash = false }: { item: NewsItem; filters?: { categories: string[]; locations: string[] }; flash?: boolean }) {
  const [preview, setPreview] = useState(false);
  const family = metaprotocolFamily(item.metaprotocol);
  return (
    <article className={`news-card ${item.confirmed ? '' : 'pending'} ${flash ? 'flash' : ''}`}>
      <header className="news-head">
        <div className="news-title">
          <div className="row" style={{ gap: 8 }}>
            {!item.confirmed && <Badge tone="amber">in the mempool</Badge>}
            {item.date ? <Link to={newsUrl({ dateFrom: item.date, dateTo: item.date })} className="news-date" title="All news for this date">{item.date}</Link> : null}
            {item.timezone && <span className="tiny dim">{item.timezone}</span>}
            <Charms charms={item.charms} />
          </div>
          <h3>
            <Link to={`/inscription/${item.id}`}>{item.title ?? item.metaprotocol ?? 'Untitled'}</Link>
          </h3>
          {item.metaprotocol && (
            <div className="small">
              <Link to={exploreUrl({ metaprotocol: item.metaprotocol })} className="muted" title="Inscriptions with exactly this metaprotocol">{item.metaprotocol}</Link>
              {family && <> · <Link to={exploreUrl({ metaprotocolContains: family })} className="dim" title="Every metaprotocol in this family">all “{family}”</Link></>}
            </div>
          )}
        </div>
        <div className="news-meta small">
          <Link to={`/inscription/${item.id}`}><Numbers number={item.number} ordNumber={item.ordNumber} /></Link>
          <span className="muted">{item.genesis.height !== null ? <>block <Link to={`/block/${item.genesis.height}`}>{item.genesis.height.toLocaleString()}</Link></> : 'unconfirmed'}</span>
          <span className="dim" title={dateTime(item.genesis.time)}><TimeAgo time={item.genesis.time} /></span>
        </div>
      </header>

      {item.events.length > 0 && (
        <ul className="news-events">
          {item.events.map((e, i) => <EventView key={i} e={e} highlight={filters} />)}
        </ul>
      )}
      {item.notes && <p className="small dim news-notes">{item.notes}</p>}

      <footer className="row small news-foot">
        {item.address && <span className="muted">to <AddressLink address={item.address} shorten={8} /></span>}
        <span className="dim">{item.contentType?.split(';')[0] ?? 'no content'} · {bytes(item.contentLength)}</span>
        <span className="spacer" />
        <button className="btn sm" onClick={() => setPreview(!preview)} aria-expanded={preview}>{preview ? 'Hide preview' : 'Preview'}</button>
        <a className="btn sm" href={contentUrl(item.id)} target="_blank" rel="noopener">Open content</a>
        <Link className="btn sm" to={`/inscribe?from=${item.id}`}>Inscribe similar</Link>
      </footer>
      {preview && (
        <div className="news-preview">
          <iframe src={contentUrl(item.id)} sandbox="allow-scripts" title={`Content of ${item.title ?? item.id}`} loading="lazy" />
        </div>
      )}
    </article>
  );
}

const PROTOCOL_TONE: Record<string, '' | 'navy' | 'green' | 'purple' | 'amber'> = { text: 'green', json: 'purple', link: 'navy', omni: 'amber' };

export function OpReturnRow({ item, flash = false }: { item: OpReturnItem; flash?: boolean }) {
  return (
    <div className={`opr-row ${item.confirmed ? '' : 'pending'} ${flash ? 'flash' : ''}`}>
      <div className="row small" style={{ gap: 8 }}>
        {!item.confirmed && <Badge tone="amber">in the mempool</Badge>}
        {item.protocol && <Badge tone={PROTOCOL_TONE[item.protocol] ?? ''}>{item.protocol}</Badge>}
        <Link to={`/tx/${item.txid}`} className="mono">{item.txid.slice(0, 12)}…:{item.vout}</Link>
        <span className="spacer" />
        {item.height !== null && <Link to={`/block/${item.height}`} className="muted">block {item.height.toLocaleString()}</Link>}
        <span className="dim" title={dateTime(item.time)}><TimeAgo time={item.time} /></span>
      </div>
      {item.text !== null ? (
        <p className="opr-text">{item.text}</p>
      ) : (
        <code className="opr-hex break">{item.pushes.length ? item.pushes.join(' ') : item.scriptHex}</code>
      )}
    </div>
  );
}
