import { useEffect, useState } from 'react';
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { SearchBar } from './SearchBar';
import { useLive } from '../lib/live';
import { useApi } from '../lib/hooks';

const BASE = import.meta.env.BASE_URL;

const NAV = [
  ['/', 'Dashboard'],
  ['/blocks', 'Blocks'],
  ['/mempool', 'Mempool'],
  ['/inscriptions', 'Inscriptions'],
  ['/tokens', 'Tokens'],
  ['/stats', 'Stats'],
  ['/docs/api', 'API'],
] as const;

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
          <button className="menu-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Menu">☰</button>
          <nav className={`nav ${open ? 'open' : ''}`} aria-label="Main">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === '/'}>
                {label}
              </NavLink>
            ))}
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
        <div className="container footer-inner">
          <Link to="/" className="brand">
            <img src={`${BASE}logo-64.png`} alt="" width="28" height="28" />
            <span className="brand-name" style={{ fontSize: 15 }}>
              Ordpool <span>GlobalBoost</span>
            </span>
          </Link>
          <span className="tagline">Ownership · Liberty · Privacy</span>
          <span className="spacer" />
          <nav className="links" aria-label="Footer">
            <a href="https://globalboo.st" target="_blank" rel="noopener">globalboo.st</a>
            <a href="https://globalboost.ai" target="_blank" rel="noopener">globalboost.ai</a>
            <a href="https://bitbucket.org/globalboost/ordpool-globalboost" target="_blank" rel="noopener">Source</a>
            <Link to="/docs/api">API</Link>
          </nav>
        </div>
      </footer>
    </>
  );
}
