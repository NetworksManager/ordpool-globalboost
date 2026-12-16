import { useMemo } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Card, ErrorBox, Loading, Pager } from '../components/ui';
import { InscriptionGrid } from '../components/Inscription';
import { useApi, useTitle } from '../lib/hooks';
import { useLive } from '../lib/live';
import type { InscriptionCard } from '../lib/api';
import { num } from '../lib/format';

const KINDS: [string, string][] = [
  ['', 'All'], ['image', 'Images'], ['svg', 'SVG'], ['html', 'HTML'], ['text', 'Text'], ['json', 'JSON'], ['video', 'Video'], ['audio', 'Audio'], ['other', 'Other'],
];
const CHARMS: [string, string][] = [['cursed', '👹 Cursed'], ['blessed', 'Blessed'], ['reinscription', '♻️ Reinscription'], ['lost', '🤔 Lost'], ['unbound', '🔓 Unbound']];

/** Every query parameter the API's /inscriptions understands, with how to show it. */
const FIELDS: { key: string; label: string; list?: boolean; type?: string; placeholder?: string }[] = [
  { key: 'category', label: 'Category', list: true, placeholder: 'Politics' },
  { key: 'location', label: 'Place', list: true, placeholder: 'Ukraine' },
  { key: 'tag', label: 'Tag or trait', list: true, placeholder: 'Background: Navy' },
  { key: 'metaprotocol', label: 'Metaprotocol (exact)' },
  { key: 'metaprotocolContains', label: 'Metaprotocol contains', placeholder: 'GlobalBoost Ordinal' },
  { key: 'title', label: 'Title (exact)' },
  { key: 'contentType', label: 'Content type', placeholder: 'text/html or image/' },
  { key: 'address', label: 'Owner address', placeholder: 'gb1p…' },
  { key: 'parent', label: 'Child of (inscription id)' },
  { key: 'delegate', label: 'Delegates to (inscription id)' },
  { key: 'dateFrom', label: 'News date from', type: 'date' },
  { key: 'dateTo', label: 'News date to', type: 'date' },
  { key: 'from', label: 'Inscribed from', type: 'date' },
  { key: 'to', label: 'Inscribed to', type: 'date' },
  { key: 'heightFrom', label: 'From block', type: 'number' },
  { key: 'heightTo', label: 'To block', type: 'number' },
];
const LABEL: Record<string, string> = Object.fromEntries([...FIELDS.map((f) => [f.key, f.label]), ['q', 'Text'], ['kind', 'Kind'], ['charm', 'Charm'], ['news', 'News'], ['metadata', 'Has metadata'], ['brc20', 'BRC-20']]);
const FILTER_KEYS = ['q', 'kind', 'brc20', 'news', 'metadata', 'charm', ...FIELDS.map((f) => f.key)];

interface Facet { value: string; count: number }

export function Explore() {
  const location = useLocation();
  const isExplore = location.pathname.startsWith('/explore');
  useTitle(isExplore ? 'Explore' : 'Inscriptions');
  const { blockTick } = useLive();
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page') ?? 0);
  const sort = params.get('sort') ?? 'number';
  const order = params.get('order') === 'asc' ? 'asc' : 'desc';
  const kind = params.get('kind') ?? '';
  const flag = (k: string) => params.get(k) === '1';

  const set = (next: Record<string, string | string[] | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      p.delete(k);
      if (v === null || v === '') continue;
      for (const x of Array.isArray(v) ? v : [v]) p.append(k, x);
    }
    if (!('page' in next)) p.delete('page');
    setParams(p);
  };

  const filterQuery = useMemo(() => {
    const p = new URLSearchParams();
    for (const k of FILTER_KEYS) for (const v of params.getAll(k)) p.append(k, v);
    return p;
  }, [params]);
  const q = new URLSearchParams(filterQuery);
  q.set('page', String(page));
  q.set('limit', '48');
  q.set('sort', sort);
  q.set('order', order);
  const { data, error, loading } = useApi<{ total: number; inscriptions: InscriptionCard[] }>(`/inscriptions?${q}`, [page === 0 ? blockTick : 0]);

  const facetUrl = (field: string) => {
    const p = new URLSearchParams(filterQuery);
    p.set('limit', '16');
    return `/facets/${field}?${p}`;
  };
  const cats = useApi<{ values: Facet[] }>(facetUrl('category'), [blockTick]);
  const locs = useApi<{ values: Facet[] }>(facetUrl('location'), [blockTick]);
  const mps = useApi<{ values: Facet[] }>(facetUrl('metaprotocol'), [blockTick]);
  const types = useApi<{ values: Facet[] }>(facetUrl('contentType'), [blockTick]);
  const tags = useApi<{ values: Facet[] }>(facetUrl('tag'), [blockTick]);

  const active: [string, string][] = [];
  for (const k of FILTER_KEYS) for (const v of params.getAll(k)) active.push([k, v]);
  const remove = (k: string, v: string) => set({ [k]: params.getAll(k).filter((x) => x !== v) });
  const add = (k: string, v: string) => {
    const cur = params.getAll(k);
    if (!cur.includes(v)) set({ [k]: FIELDS.find((f) => f.key === k)?.list || k === 'charm' ? [...cur, v] : v });
  };

  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">{isExplore ? 'Discover' : 'Gallery'}</span>
          <h1>{isExplore ? 'Explore inscriptions' : 'Inscriptions'} {data && <span className="muted small">{num(data.total)}</span>}</h1>
          <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
            Combine any filters: category, place, metaprotocol, title, dates, content type, owner, charms. Every link on an inscription page opens a view like this one, and the address bar always holds a link you can share.
          </p>
        </div>
      </div>

      <div className="explore-layout">
        <div className="explore-main">
          <Card>
            <form className="row filter-bar" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); set({ q: String(f.get('q') ?? '').trim() || null }); }}>
              <input className="input" name="q" defaultValue={params.get('q') ?? ''} key={params.get('q') ?? ''} placeholder="Search titles, metaprotocols, metadata, content types" aria-label="Search inscriptions" />
              <select className="input sm" value={`${sort}:${order}`} onChange={(e) => { const [s, o] = e.target.value.split(':'); set({ sort: s === 'number' ? null : s, order: o === 'desc' ? null : o }); }} aria-label="Sort">
                <option value="number:desc">Newest first</option>
                <option value="number:asc">Oldest first</option>
                <option value="date:desc">Metadata date, newest</option>
                <option value="date:asc">Metadata date, oldest</option>
                <option value="size:desc">Largest content</option>
                <option value="size:asc">Smallest content</option>
                <option value="fee:desc">Highest genesis fee</option>
              </select>
              <button className="btn sm" type="submit">Search</button>
            </form>
            <div className="chips" style={{ marginBottom: 8 }}>
              {KINDS.map(([k, label]) => (
                <button key={k} className={`chip ${kind === k && !flag('brc20') ? 'active' : ''}`} onClick={() => set({ kind: k || null, brc20: null })}>{label}</button>
              ))}
              <button className={`chip ${flag('brc20') ? 'active' : ''}`} onClick={() => set({ brc20: flag('brc20') ? null : '1', kind: null })}>BRC-20</button>
            </div>
            <div className="chips">
              <button className={`chip ${flag('news') ? 'active' : ''}`} onClick={() => set({ news: flag('news') ? null : '1' })}>📰 News</button>
              <button className={`chip ${flag('metadata') ? 'active' : ''}`} onClick={() => set({ metadata: flag('metadata') ? null : '1' })}>{'{ }'} Has metadata</button>
              {CHARMS.map(([c, label]) => {
                const on = params.getAll('charm').includes(c);
                return <button key={c} className={`chip ${on ? 'active' : ''}`} onClick={() => (on ? remove('charm', c) : add('charm', c))}>{label}</button>;
              })}
            </div>
            <details className="more-filters">
              <summary>More filters</summary>
              <form
                className="filter-grid"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const next: Record<string, string | string[] | null> = {};
                  for (const field of FIELDS) {
                    const v = String(f.get(field.key) ?? '').trim();
                    if (field.list) next[field.key] = v ? [...new Set([...params.getAll(field.key), v])] : params.getAll(field.key);
                    else next[field.key] = v || null;
                  }
                  set(next);
                }}
              >
                {FIELDS.map((field) => (
                  <label key={field.key} className="field">
                    <span>{field.label}{field.list ? ' (adds)' : ''}</span>
                    <input className="input sm" name={field.key} type={field.type ?? 'text'} placeholder={field.placeholder} defaultValue={field.list ? '' : params.get(field.key) ?? ''} key={`${field.key}:${params.get(field.key) ?? ''}`} />
                  </label>
                ))}
                <div className="row" style={{ gridColumn: '1 / -1' }}><button className="btn sm primary" type="submit">Apply filters</button></div>
              </form>
            </details>
            {active.length > 0 && (
              <div className="row small" style={{ marginTop: 12 }}>
                <span className="muted">Filters:</span>
                {active.map(([k, v]) => (
                  <button key={`${k}=${v}`} className="chip active" onClick={() => remove(k, v)} title="Remove filter">
                    <span className="dim">{LABEL[k] ?? k}:</span> {v === '1' && ['news', 'metadata', 'brc20'].includes(k) ? 'yes' : v} ✕
                  </button>
                ))}
                <button className="btn sm" onClick={() => setParams(new URLSearchParams())}>Clear all</button>
              </div>
            )}
          </Card>

          <Card>
            {error && <ErrorBox error={error} />}
            {loading && !data ? <Loading lines={6} /> : <InscriptionGrid items={data?.inscriptions ?? []} />}
            {data && data.total > 48 && <Pager page={page} total={data.total} perPage={48} hasNext={(page + 1) * 48 < data.total} onPage={(p) => set({ page: String(p) })} />}
          </Card>
        </div>

        <aside className="explore-side">
          <FacetCard title="Categories" facets={cats.data?.values} onPick={(v) => add('category', v)} active={params.getAll('category')} />
          <FacetCard title="Places" facets={locs.data?.values} onPick={(v) => add('location', v)} active={params.getAll('location')} prefix="📍 " />
          <FacetCard title="Metaprotocols" facets={mps.data?.values} onPick={(v) => set({ metaprotocol: v })} active={params.getAll('metaprotocol')} />
          <FacetCard title="Content types" facets={types.data?.values} onPick={(v) => set({ contentType: v, kind: null })} active={params.getAll('contentType')} />
          <FacetCard title="Tags and traits" facets={tags.data?.values} onPick={(v) => add('tag', v)} active={params.getAll('tag')} />
          <Card title="Feeds">
            <div className="col-links small">
              <Link to="/news">📰 Live news feed</Link>
              <Link to="/news?tab=opreturn">OP_RETURN messages</Link>
              <Link to="/explore?charm=cursed">👹 Cursed inscriptions</Link>
              <Link to="/explore?metadata=1">{'{ }'} With metadata</Link>
              <Link to="/inscribe">✍ Inscribe something new</Link>
            </div>
          </Card>
        </aside>
      </div>
    </>
  );
}

function FacetCard({ title, facets, onPick, active, prefix = '' }: { title: string; facets: Facet[] | undefined; onPick: (v: string) => void; active: string[]; prefix?: string }) {
  if (facets && facets.length === 0) return null;
  return (
    <Card title={title}>
      {!facets ? <Loading lines={3} /> : (
        <div className="chips">
          {facets.map((f) => (
            <button key={f.value} className={`chip ${active.includes(f.value) ? 'active' : ''}`} onClick={() => onPick(f.value)} title={f.value}>
              <span className="chip-text">{prefix}{f.value}</span> <span className="dim">{f.count.toLocaleString()}</span>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}
