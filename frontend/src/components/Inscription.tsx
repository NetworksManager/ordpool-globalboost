import { Link } from 'react-router-dom';
import { contentUrl, previewUrl, type ContentKind, type InscriptionCard as Card, type Brc20 } from '../lib/api';

const GLYPH: Record<ContentKind, string> = {
  image: '🖼', svg: '◇', html: '</>', text: '¶', json: '{ }', audio: '♪', video: '▶', model: '⬢', pdf: 'PDF', other: '◈',
};

/**
 * Renders inscription content safely:
 * - images and SVG through <img> (SVG scripts never run in an <img>)
 * - HTML in an iframe sandboxed without same-origin access
 * - text and JSON through the server's preview page (no scripts allowed)
 */
export function InscriptionMedia({ id, kind, mode = 'thumb', title }: { id: string; kind: ContentKind; mode?: 'thumb' | 'full'; title?: string }) {
  const label = title ?? `Inscription ${id}`;
  switch (kind) {
    case 'image':
    case 'svg':
      return <img src={contentUrl(id)} alt={label} loading="lazy" decoding="async" />;
    case 'html':
      return <iframe src={contentUrl(id)} sandbox="allow-scripts" loading="lazy" title={label} scrolling="no" />;
    case 'text':
    case 'json':
      return <iframe src={previewUrl(id)} sandbox="" loading="lazy" title={label} />;
    case 'video':
      return mode === 'full' ? <video src={contentUrl(id)} controls loop muted playsInline /> : <Placeholder kind={kind} />;
    case 'audio':
      return mode === 'full' ? <audio src={contentUrl(id)} controls /> : <Placeholder kind={kind} />;
    case 'pdf':
      return mode === 'full' ? <iframe src={contentUrl(id)} sandbox="" title={label} /> : <Placeholder kind={kind} />;
    default:
      return <Placeholder kind={kind} />;
  }
}

function Placeholder({ kind, text }: { kind: ContentKind; text?: string }) {
  return (
    <div className="placeholder">
      <span className="glyph">{GLYPH[kind] ?? '◈'}</span>
      <span>{text ?? kind}</span>
    </div>
  );
}

export function Brc20Badge({ op }: { op: Brc20 }) {
  const tone = op.op === 'deploy' ? 'purple' : op.op === 'mint' ? 'green' : 'amber';
  return (
    <span className={`badge ${tone}`} title="BRC-20 style token inscription (not validated)">
      {op.op} {op.tick.toUpperCase()}
      {op.amt ? ` ${Number(op.amt).toLocaleString()}` : ''}
    </span>
  );
}

export function InscriptionCardView({ ins }: { ins: Card }) {
  return (
    <Link to={`/inscription/${ins.id}`} className="ins-card">
      <div className="ins-media">
        <InscriptionMedia id={ins.id} kind={ins.kind} />
      </div>
      <div className="ins-meta">
        <span className="num" title={ins.ordNumber !== null && ins.ordNumber !== undefined ? `ord ${ins.ordNumber}` : undefined}>
          #{ins.number.toLocaleString()}
          {ins.charms?.map((c) => <span key={c.name} className="card-charm" title={c.name}>{c.icon}</span>)}
        </span>
        {ins.brc20 ? <Brc20Badge op={ins.brc20} /> : <span className="dim tiny">{ins.contentType?.split(';')[0] ?? 'delegate'}</span>}
      </div>
      {(ins.title || ins.metaprotocol) && <div className="ins-title" title={ins.title ?? ins.metaprotocol ?? ''}>{ins.isNews && '📰 '}{ins.title ?? ins.metaprotocol}</div>}
    </Link>
  );
}

export function InscriptionGrid({ items, small = false }: { items: Card[]; small?: boolean }) {
  if (items.length === 0) return <div className="center-msg">No inscriptions yet.</div>;
  return (
    <div className={`ins-grid ${small ? 'small' : ''}`}>
      {items.map((i) => (
        <InscriptionCardView key={i.id} ins={i} />
      ))}
    </div>
  );
}
