import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider, useNavigate, useSearchParams, Link } from 'react-router-dom';
import './styles.css';
import { LiveProvider } from './lib/live';
import { SiteProvider } from './lib/site';
import { api } from './lib/api';
import { Layout } from './components/Layout';
import { Card, Loading } from './components/ui';
import { routeFor } from './components/SearchBar';
import { Home } from './pages/Home';
import { Blocks, BlockPage } from './pages/Blocks';
import { TxPage } from './pages/Tx';
import { AddressPage } from './pages/Address';
import { InscriptionPage, BoostPage } from './pages/Inscription';
import { Explore } from './pages/Explore';
import { NewsPage } from './pages/News';
import { EcosystemPage } from './pages/Ecosystem';
import { Mempool } from './pages/Mempool';
import { Tokens, Brc20Token, RunePage } from './pages/Tokens';
import { StatsPage } from './pages/Stats';
import { ApiDocs } from './pages/ApiDocs';
import { MarketPage, ListingPage, SellPage } from './pages/Market';
import { PrivacyPage } from './pages/Privacy';

// The inscribe tool carries the signing libraries; load it only when it is opened.
const InscribePage = lazy(() => import('./pages/Inscribe').then((m) => ({ default: m.InscribePage })));
// The swap page is a page of its own with its own forms; the dashboard only needs the small card.
const SwapPage = lazy(() => import('./pages/Swap').then((m) => ({ default: m.SwapPage })));
const DeskPage = lazy(() => import('./pages/Desk').then((m) => ({ default: m.DeskPage })));
const swapPage = <Suspense fallback={<Card><Loading lines={6} /></Card>}><SwapPage /></Suspense>;

/** /search?q=... deep links (also used by browsers' "search this site"). */
function SearchPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [missing, setMissing] = useState(false);
  const q = params.get('q') ?? '';
  useEffect(() => {
    if (!q) return;
    api<{ type: string; id: string }>(`/search?q=${encodeURIComponent(q)}`)
      .then((r) => {
        const to = routeFor(r as never);
        if (to) navigate(to, { replace: true });
        else setMissing(true);
      })
      .catch(() => setMissing(true));
  }, [q, navigate]);
  return <Card title="Search">{missing ? <p>Nothing found for <code>{q}</code>.</p> : <Loading />}</Card>;
}

function NotFound() {
  return (
    <Card title="Page not found">
      <p className="muted">That page does not exist. <Link to="/">Go to the dashboard</Link>.</p>
    </Card>
  );
}

const router = createBrowserRouter(
  [
    {
      element: <Layout />,
      children: [
        { path: '/', element: <Home /> },
        { path: '/blocks', element: <Blocks /> },
        { path: '/block/:id', element: <BlockPage /> },
        { path: '/tx/:txid', element: <TxPage /> },
        { path: '/address/:address', element: <AddressPage /> },
        { path: '/mempool', element: <Mempool /> },
        { path: '/inscriptions', element: <Explore /> },
        { path: '/explore', element: <Explore /> },
        { path: '/news', element: <NewsPage /> },
        { path: '/inscribe', element: <Suspense fallback={<Card><Loading lines={6} /></Card>}><InscribePage /></Suspense> },
        { path: '/ecosystem', element: <EcosystemPage /> },
        { path: '/market', element: <MarketPage /> },
        { path: '/market/sell', element: <SellPage /> },
        { path: '/market/listing/:id', element: <ListingPage /> },
        { path: '/swap', element: swapPage },
        { path: '/get-bsty', element: swapPage },
        { path: '/desk', element: <Suspense fallback={<Card><Loading lines={6} /></Card>}><DeskPage /></Suspense> },
        { path: '/privacy', element: <PrivacyPage /> },
        { path: '/inscription/:id', element: <InscriptionPage /> },
        // ord says "sat"; GlobalBoost says "boost". Old /sat links keep working.
        { path: '/boost/:boost', element: <BoostPage /> },
        { path: '/sat/:boost', element: <BoostPage /> },
        { path: '/tokens', element: <Tokens /> },
        { path: '/tokens/brc20/:tick', element: <Brc20Token /> },
        { path: '/rune/:name', element: <RunePage /> },
        { path: '/stats', element: <StatsPage /> },
        { path: '/docs/api', element: <ApiDocs /> },
        { path: '/search', element: <SearchPage /> },
        { path: '*', element: <NotFound /> },
      ],
    },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' },
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SiteProvider>
      <LiveProvider>
        <RouterProvider router={router} />
      </LiveProvider>
    </SiteProvider>
  </StrictMode>,
);
