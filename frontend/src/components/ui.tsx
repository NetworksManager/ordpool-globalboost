import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { bsty, short, timeAgo, dateTime, feeRate as fmtFee } from '../lib/format';
import { feeColor } from '../lib/fees';
import { useNow } from '../lib/hooks';

export function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="icon-btn"
      title="Copy"
      aria-label="Copy to clipboard"
      onClick={(e) => {
        e.preventDefault();
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      {done ? '✓' : '⧉'}
    </button>
  );
}

export function Hash({ value, to, shorten, copy = true }: { value: string; to?: string; shorten?: number; copy?: boolean }) {
  const text = shorten ? short(value, shorten, shorten) : value;
  return (
    <span className="hash-line">
      {to ? (
        <Link to={to} className="hash" title={value}>
          {text}
        </Link>
      ) : (
        <span className="hash" title={value}>
          {text}
        </span>
      )}
      {copy && <Copy text={value} />}
    </span>
  );
}

/** An amount given in boosts (1 BSTY = 100,000,000 boosts), shown in BSTY. Hover shows the boosts. */
export function Amount({ boosts, unit = true, signed = false, className = '' }: { boosts: number | null | undefined; unit?: boolean; signed?: boolean; className?: string }) {
  if (boosts === null || boosts === undefined) return <span className={className}>–</span>;
  const cls = signed ? (boosts > 0 ? 'green' : boosts < 0 ? 'red' : '') : '';
  return (
    <span className={`mono ${cls} ${className}`} title={`${boosts.toLocaleString()} ${Math.abs(boosts) === 1 ? 'boost' : 'boosts'}`}>
      {signed && boosts > 0 ? '+' : ''}
      {bsty(boosts)}
      {unit && <span className="dim"> BSTY</span>}
    </span>
  );
}

/** An amount in boosts, shown as boosts (for postage, fees and output values of inscriptions). */
export function Boosts({ value, className = '' }: { value: number | null | undefined; className?: string }) {
  if (value === null || value === undefined) return <span className={className}>–</span>;
  return <span className={`mono ${className}`}>{value.toLocaleString()} <span className="dim">{value === 1 ? 'boost' : 'boosts'}</span></span>;
}

export function AddressLink({ address, shorten }: { address: string | null; shorten?: number }) {
  if (!address) return <span className="dim">no address</span>;
  return (
    <Link to={`/address/${address}`} className="mono" title={address}>
      {shorten ? short(address, shorten, shorten) : address}
    </Link>
  );
}

export function FeeRate({ rate, dot = true }: { rate: number | null | undefined; dot?: boolean }) {
  return (
    <span className="row nowrap" style={{ gap: 6, display: 'inline-flex' }}>
      {dot && <span className="fee-dot" style={{ background: feeColor(rate) }} />}
      <span>{fmtFee(rate)}</span>
      <span className="dim small">boost/vB</span>
    </span>
  );
}

export function TimeAgo({ time }: { time: number | null | undefined }) {
  const now = useNow();
  return <span title={dateTime(time)}>{timeAgo(time, now)}</span>;
}

export function Badge({ children, tone = '' }: { children: ReactNode; tone?: '' | 'red' | 'navy' | 'green' | 'amber' | 'purple' }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Loading({ lines = 3 }: { lines?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-busy="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: 18, width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}

export function ErrorBox({ error }: { error: string }) {
  return <div className="notice error">{error}</div>;
}

export function Stat({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {sub && <span className="sub">{sub}</span>}
    </div>
  );
}

export function KV({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <table className="kv">
      <tbody>
        {rows.map(([k, v], i) => (
          <tr key={i}>
            <td>{k}</td>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Pager({ page, hasNext, onPage, total, perPage }: { page: number; hasNext: boolean; onPage: (p: number) => void; total?: number; perPage?: number }) {
  const pages = total !== undefined && perPage ? Math.max(1, Math.ceil(total / perPage)) : null;
  return (
    <div className="pager">
      <button className="btn sm" disabled={page === 0} onClick={() => onPage(0)} aria-label="First page">«</button>
      <button className="btn sm" disabled={page === 0} onClick={() => onPage(page - 1)}>‹ Prev</button>
      <span className="muted small">Page {page + 1}{pages ? ` of ${pages.toLocaleString()}` : ''}</span>
      <button className="btn sm" disabled={!hasNext} onClick={() => onPage(page + 1)}>Next ›</button>
    </div>
  );
}

export function Card({ title, more, children, className = '' }: { title?: ReactNode; more?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || more) && (
        <div className="card-title">
          {title && <h2>{title}</h2>}
          {more && <span className="more">{more}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

export function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}
