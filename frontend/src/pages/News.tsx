import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, ErrorBox, Loading, Pager } from '../components/ui';
import { NewsCard, OpReturnRow, EventView } from '../components/News';
import { useApi, useTitle } from '../lib/hooks';
import { useLive } from '../lib/live';
import type { NewsItem, OpReturnItem, Paged } from '../lib/api';
import { num } from '../lib/format';

interface Facet { value: string; count: number }

const LIST_KEYS = ['category', 'location'] as const;

/** Remembers which ids were already on screen so new arrivals can be highlighted. */
function useFresh(ids: string[] | undefined) {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!ids) return;
    if (seen.current === null) {
      seen.current = new Set(ids);
      return;
    }
    const added = ids.filter((id) => !seen.current!.has(id));
    added.forEach((id) => seen.current!.add(id));
    if (added.length) {
      setFresh(new Set(added));
      const t = setTimeout(() => setFresh(new Set()), 4000);
      return () => clearTimeout(t);
    }
  }, [ids?.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  return fresh;
}

export function NewsPage() {
  useTitle('Live news');
  const { feedTick, connected } = useLive();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'opreturn' ? 'opreturn' : 'news';
  const view = params.get('view') === 'events' ? 'events' : 'days';
  const page = Number(params.get('page') ?? 0);
  const categories = params.getAll('category');
  const locations = params.getAll('location');
  const q = params.get('q') ?? '';
  const dateFrom = params.get('dateFrom') ?? '';
  const dateTo = params.get('dateTo') ?? '';
  const sort = params.get('sort') ?? 'number';
  const order = params.get('order') === 'asc' ? 'asc' : 'desc';

  const set = (next: Record<string, string | string[] | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      p.delete(k);
      if (v === null || v === '') continue;
      for (const x of Array.isArray(v) ? v : [v]) p.append(k, x);
    }
    if (!('page' in next)) p.delete('page');
    setParams(p, { replace: true });
  };

  const filterQuery = useMemo(() => {
    const p = new URLSearchParams();
    categories.forEach((c) => p.append('category', c));
    locations.forEach((l) => p.append('location', l));
    if (q) p.set('q', q);
    if (dateFrom) p.set('dateFrom', dateFrom);
    if (dateTo) p.set('dateTo', dateTo);
    return p;
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const newsQuery = new URLSearchParams(filterQuery);
  newsQuery.set('page', String(page));
  newsQuery.set('limit', '20');
  newsQuery.set('sort', sort);
  newsQuery.set('order', order);
  const news = useApi<Paged<NewsItem>>(tab === 'news' ? `/news?${newsQuery}` : null, [page === 0 ? feedTick : 0]);
  const opq = new URLSearchParams({ page: String(page), limit: '30' });
  if (q) opq.set('q', q);
  const ops = useApi<Paged<OpReturnItem>>(tab === 'opreturn' ? `/opreturns?${opq}` : null, [page === 0 ? feedTick : 0]);

  const facetQuery = new URLSearchParams(filterQuery);
  facetQuery.set('news', '1');
  facetQuery.set('limit', '24');
  const catFacets = useApi<{ values: Facet[] }>(tab === 'news' ? `/facets/category?${facetQuery}` : null, [feedTick]);
  const locFacets = useApi<{ values: Facet[] }>(tab === 'news' ? `/facets/location?${facetQuery}` : null, [feedTick]);

  const items = useMemo(() => [...(news.data?.pending ?? []), ...(news.data?.items ?? [])], [news.data]);
  const freshNews = useFresh(news.data ? items.map((i) => i.id) : undefined);
  const opItems = useMemo(() => [...(ops.data?.pending ?? []), ...(ops.data?.items ?? [])], [ops.data]);
  const freshOps = useFresh(ops.data ? opItems.map((o) => `${o.txid}:${o.vout}`) : undefined);
  const highlight = { categories, locations };
  const hasFilters = categories.length > 0 || locations.length > 0 || !!q || !!dateFrom || !!dateTo;

  const toggle = (key: (typeof LIST_KEYS)[number], value: string) => {
    const cur = params.getAll(key);
    set({ [key]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value] });
  };

  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">On-chain, as it happens</span>
          <h1>Live news feed</h1>
          <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
            “Today’s Major Events” inscriptions from the Google News RSS flow and OP_RETURN messages, shown as soon as they reach the mempool and again when they confirm.
            Every category, place and date is a link.
          </p>
        </div>
        <div className="nav-arrows">
          <span className={`live-pill ${connected ? 'on' : ''}`}><span className="live-dot on" /> {connected ? 'Live' : 'Refreshing every 10 s'}</span>
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'news'} className={tab === 'news' ? 'active' : ''} onClick={() => set({ tab: null, page: null })}>
          News inscriptions {news.data && <span className="count">{num(news.data.total)}</span>}
        </button>
        <button role="tab" aria-selected={tab === 'opreturn'} className={tab === 'opreturn' ? 'active' : ''} onClick={() => set({ tab: 'opreturn', page: null })}>
          OP_RETURN messages {ops.data && <span className="count">{num(ops.data.total)}</span>}
        </button>
      </div>

      <div className="news-layout">
        <div className="news-main">
          <form className="row filter-bar" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); set({ q: String(f.get('q') ?? '').trim() || null }); }}>
            <input className="input" name="q" defaultValue={q} key={q} placeholder={tab === 'news' ? 'Search headlines, summaries, places' : 'Search message text'} aria-label="Search the feed" />
            {tab === 'news' && (
              <>
                <label className="small muted">From <input className="input sm" type="date" value={dateFrom} onChange={(e) => set({ dateFrom: e.target.value || null })} /></label>
                <label className="small muted">To <input className="input sm" type="date" value={dateTo} onChange={(e) => set({ dateTo: e.target.value || null })} /></label>
                <select className="input sm" value={`${sort}:${order}`} onChange={(e) => { const [s, o] = e.target.value.split(':'); set({ sort: s === 'number' ? null : s, order: o === 'desc' ? null : o }); }} aria-label="Sort">
                  <option value="number:desc">Newest on chain</option>
                  <option value="number:asc">Oldest on chain</option>
                  <option value="date:desc">News date, newest</option>
                  <option value="date:asc">News date, oldest</option>
                </select>
                <div className="seg" role="group" aria-label="Layout">
                  <button type="button" className={view === 'days' ? 'active' : ''} onClick={() => set({ view: null })}>By day</button>
                  <button type="button" className={view === 'events' ? 'active' : ''} onClick={() => set({ view: 'events' })}>By event</button>
                </div>
              </>
            )}
            <button className="btn sm" type="submit">Search</button>
          </form>

          {hasFilters && (
            <div className="row small" style={{ marginBottom: 12 }}>
              <span className="muted">Showing</span>
              {categories.map((c) => <button key={c} className="chip active" onClick={() => toggle('category', c)} title="Remove filter">{c} ✕</button>)}
              {locations.map((l) => <button key={l} className="chip active" onClick={() => toggle('location', l)} title="Remove filter">📍 {l} ✕</button>)}
              {q && <button className="chip active" onClick={() => set({ q: null })}>“{q}” ✕</button>}
              {(dateFrom || dateTo) && <button className="chip active" onClick={() => set({ dateFrom: null, dateTo: null })}>{dateFrom || '…'} → {dateTo || '…'} ✕</button>}
              <button className="btn sm" onClick={() => set({ category: null, location: null, q: null, dateFrom: null, dateTo: null })}>Clear all</button>
            </div>
          )}

          {tab === 'news' && (
            <>
              {news.error && <ErrorBox error={news.error} />}
              {!news.data ? <Card><Loading lines={6} /></Card> : items.length === 0 ? (
                <Card><div className="center-msg">No news inscriptions {hasFilters ? 'match these filters' : 'yet'}.</div></Card>
              ) : view === 'days' ? (
                <div className="news-list">
                  {items.map((it) => <NewsCard key={it.id} item={it} filters={highlight} flash={freshNews.has(it.id)} />)}
                </div>
              ) : (
                <Card>
                  <ul className="news-events flat" aria-label="Events">
                    {items.flatMap((it) =>
                      it.events
                        .filter((e) => categories.every((c) => e.category?.includes(c)) && locations.every((l) => e.location?.includes(l)))
                        .map((e, i) => (
                          <li key={`${it.id}-${i}`} className={`event-row ${freshNews.has(it.id) ? 'flash' : ''}`}>
                            <div className="tiny dim">
                              <Link to={`/inscription/${it.id}`}>{it.date ?? it.title}</Link>
                              {!it.confirmed && <span className="amber"> · in the mempool</span>}
                            </div>
                            <EventView e={e} as="div" />
                          </li>
                        )),
                    )}
                  </ul>
                </Card>
              )}
              {news.data && news.data.total > 20 && <Pager page={page} total={news.data.total} perPage={20} hasNext={(page + 1) * 20 < news.data.total} onPage={(p) => set({ page: String(p) })} />}
            </>
          )}

          {tab === 'opreturn' && (
            <Card>
              <p className="small muted" style={{ marginTop: 0 }}>
                OP_RETURN outputs carry short messages that are not inscriptions. On GlobalBoost they are reserved for the automated news flow for now, so the inscribe tool does not write them.
                Segwit commitments and runestones are left out (runestones are under <Link to="/tokens">Tokens</Link>).
              </p>
              {ops.error && <ErrorBox error={ops.error} />}
              {!ops.data ? <Loading lines={6} /> : opItems.length === 0 ? <div className="center-msg">No OP_RETURN messages {q ? 'match this search' : 'yet'}.</div> : (
                <div className="opr-list">{opItems.map((o) => <OpReturnRow key={`${o.txid}:${o.vout}`} item={o} flash={freshOps.has(`${o.txid}:${o.vout}`)} />)}</div>
              )}
              {ops.data && ops.data.total > 30 && <Pager page={page} total={ops.data.total} perPage={30} hasNext={(page + 1) * 30 < ops.data.total} onPage={(p) => set({ page: String(p) })} />}
            </Card>
          )}
        </div>

        {tab === 'news' && (
          <aside className="news-side">
            <Card title="Categories">
              <FacetList facets={catFacets.data?.values} active={categories} onPick={(v) => toggle('category', v)} />
            </Card>
            <Card title="Places">
              <FacetList facets={locFacets.data?.values} active={locations} onPick={(v) => toggle('location', v)} prefix="📍 " />
            </Card>
            <Card title="Make your own">
              <p className="small muted" style={{ marginTop: 0 }}>Inscribe a page with the same structured fields: title, date, events with categories, places and summaries.</p>
              <Link className="btn sm primary" to="/inscribe?template=news">Open the inscribe tool</Link>
            </Card>
          </aside>
        )}
      </div>
    </>
  );
}

function FacetList({ facets, active, onPick, prefix = '' }: { facets: Facet[] | undefined; active: string[]; onPick: (v: string) => void; prefix?: string }) {
  if (!facets) return <Loading lines={4} />;
  if (facets.length === 0) return <div className="small dim">Nothing yet.</div>;
  return (
    <div className="chips">
      {facets.map((f) => (
        <button key={f.value} className={`chip ${active.includes(f.value) ? 'active' : ''}`} onClick={() => onPick(f.value)}>
          {prefix}{f.value} <span className="dim">{f.count}</span>
        </button>
      ))}
    </div>
  );
}
