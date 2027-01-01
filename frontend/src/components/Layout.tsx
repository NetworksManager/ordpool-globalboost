import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { SearchBar } from './SearchBar';
import { useLive } from '../lib/live';
import { useApi } from '../lib/hooks';
import { ECOSYSTEM, type EcoLink } from '../lib/links';
import { useBurner } from '../lib/site';

const BASE = import.meta.env.BASE_URL;

const NAV = [
  ['/', 'Dashboard'],
  ['/blocks', 'Blocks'],
  ['/mempool', 'Mempool'],
  ['/explore', 'Explore'],
  ['/market', 'Market'],
  ['/swap', 'Get BSTY'],
  ['/news', 'Live news'],
  ['/inscribe', 'Inscribe'],
  ['/tokens', 'Tokens'],
  ['/stats', 'Stats'],
] as const;

/** An ecosystem link: a router link for pages of this explorer, a new tab for other sites. */
export function EcoAnchor({ link, children, className }: { link: EcoLink; children?: React.ReactNode; className?: string }) {
  if (link.internal) return <Link to={link.href} className={className}>{children ?? link.label}</Link>;
  return <a href={link.href} target="_blank" rel="noopener" className={className}>{children ?? link.label}</a>;
}

function EcosystemMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="eco-menu" ref={ref}>
      <button className={`eco-btn ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="true">
        Ecosystem <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="eco-panel" role="menu">
          {ECOSYSTEM.map((g) => (
            <div key={g.title} className="eco-col">
              <div className="eco-title">{g.title}</div>
              {g.links.map((l) => (
                <EcoAnchor key={l.label} link={l} className="eco-link">
                  <span>{l.label}{!l.internal && <span className="ext" aria-hidden="true"> ↗</span>}</span>
                  <span className="eco-desc">{l.description}</span>
                </EcoAnchor>
              ))}
            </div>
          ))}
          <div className="eco-foot"><Link to="/ecosystem">All tools and links ›</Link></div>
        </div>
      )}
    </div>
  );
}

interface Status {
  chain: string | null;
  nodeHeight: number | null;
  indexedHeight: number | null;
  syncing: boolean;
  progress: number;
  nodeError: string | null;
}

function SyncBanner() {
  const { blockTick } = useLive();
  const { data } = useApi<Status>('/status', [blockTick]);
  if (!data) return null;
  if (data.nodeError) {
    return <div className="notice error container" style={{ marginTop: 12 }}>The explorer cannot reach its GlobalBoost node right now: {data.nodeError}</div>;
  }
  if (!data.syncing) return null;
  return (
    <div className="container" style={{ marginTop: 12 }}>
      <div className="notice warn">
        Indexing the chain: block {data.indexedHeight?.toLocaleString() ?? 0} of {data.nodeHeight?.toLocaleString()} ({(data.progress * 100).toFixed(1)}%). Recent data appears once indexing catches up.
        <div className="progress" style={{ marginTop: 8 }}><div style={{ width: `${data.progress * 100}%` }} /></div>
      </div>
    </div>
  );
}

function ChainBadge() {
  const { data } = useApi<Status>('/status');
  if (!data?.chain || data.chain === 'main') return null;
  return <span className="badge amber" title="This explorer is connected to a test network">{data.chain}</span>;
}

export function Layout() {
  const [open, setOpen] = useState(false);
  const { connected } = useLive();
  const burner = useBurner();
  const location = useLocation();
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <>
      <header className="header">
        <div className="container header-inner">
          <Link to="/" className="brand" aria-label="Ordpool GlobalBoost home">
            <img src={`${BASE}logo-64.png`} alt="" width="36" height="36" />
            <span>
              <span className="brand-name">
                Ordpool <span>GlobalBoost</span>
              </span>
              <span className="brand-sub">BSTY Ordinals Explorer</span>
            </span>
          </Link>
          <ChainBadge />
          <a className="header-burner" href={burner.home} target="_blank" rel="noopener" title="GlobalBoost Burner: a wallet in your browser, ready in one click. Opens in a new tab.">
            <span aria-hidden="true">🔥</span> <span className="label">Burner wallet</span><span className="ext label" aria-hidden="true"> ↗</span>
          </a>
          <button className="menu-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Menu">☰</button>
          <nav className={`nav ${open ? 'open' : ''}`} aria-label="Main">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === '/'}>
                {label}
              </NavLink>
            ))}
            <EcosystemMenu />
          </nav>
          <div className="header-search">
            <SearchBar />
          </div>
          <span className={`live-dot ${connected ? 'on' : ''}`} title={connected ? 'Live updates connected' : 'Live updates reconnecting'} />
        </div>
      </header>
      <SyncBanner />
      <main className="container page">
        <Outlet />
      </main>
      <footer className="footer">
        <div className="container">
          <div className="footer-grid">
            <div className="footer-brand">
              <Link to="/" className="brand">
                <img src={`${BASE}logo-64.png`} alt="" width="28" height="28" />
                <span className="brand-name" style={{ fontSize: 15 }}>
                  Ordpool <span>GlobalBoost</span>
                </span>
              </Link>
              <span className="tagline">Ownership · Liberty · Privacy</span>
              <span className="small dim">Amounts are in BSTY; 1 BSTY = 100,000,000 boosts. Fee rates are in boost/vB.</span>
              <span className="small dim">No accounts, no cookies, no keys held. <Link to="/privacy">What this explorer sees ›</Link></span>
            </div>
            {ECOSYSTEM.map((g) => (
              <nav key={g.title} className="footer-col" aria-label={g.title}>
                <div className="footer-title">{g.title}</div>
                {g.links.map((l) => <EcoAnchor key={l.label} link={l} />)}
              </nav>
            ))}
          </div>
        </div>
      </footer>
    </>
  );
}
