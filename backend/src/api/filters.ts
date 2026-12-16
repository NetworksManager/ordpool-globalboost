/**
 * Inscription filters shared by /inscriptions, /news, /facets and /related.
 * Every filter combines with the others (AND); repeating a list filter such as
 * ?category=A&category=B asks for inscriptions that have both.
 */
import { badRequest, intParam } from './context.js';
import { jubileeHeight, CHARM_ICONS } from '../lib/derived.js';
import type { ChainName } from '../lib/chain.js';

export const KINDS = new Set(['image', 'text', 'html', 'svg', 'json', 'audio', 'video', 'model', 'pdf', 'other']);
export const CHARM_FILTERS = new Set(['cursed', 'vindicated', 'reinscription', 'lost', 'unbound', 'blessed']);

export type FilterQuery = Record<string, string | string[] | undefined>;

export interface Filters {
  where: string[];
  params: unknown[];
  /** Normalised filters, echoed back so clients can show what is applied. */
  applied: Record<string, string | string[]>;
}

const list = (v: string | string[] | undefined): string[] =>
  (Array.isArray(v) ? v : v === undefined ? [] : [v]).map((s) => String(s).trim()).filter((s) => s.length > 0 && s.length <= 300).slice(0, 10);

const one = (v: string | string[] | undefined): string | null => {
  const s = Array.isArray(v) ? v[0] : v;
  if (s === undefined) return null;
  const t = String(s).trim();
  return t.length ? t.slice(0, 300) : null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const RE_ID = /^[0-9a-f]{64}i\d+$/;

/** A unix time from seconds or a YYYY-MM-DD date (start of that day, UTC). */
function timeParam(v: string | null, name: string, endOfDay = false): number | null {
  if (v === null) return null;
  if (/^\d+$/.test(v)) return Number(v);
  if (ISO_DATE.test(v)) {
    const t = Date.parse(`${v}T00:00:00Z`);
    if (Number.isNaN(t)) throw badRequest(`${name} must be a date (YYYY-MM-DD) or a unix time`);
    return t / 1000 + (endOfDay ? 86_399 : 0);
  }
  throw badRequest(`${name} must be a date (YYYY-MM-DD) or a unix time`);
}

export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export function buildFilters(q: FilterQuery, chain: ChainName, alias = ''): Filters {
  const a = alias ? `${alias}.` : '';
  const where: string[] = [];
  const params: unknown[] = [];
  const applied: Record<string, string | string[]> = {};
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  const kind = one(q.kind);
  if (kind) {
    if (!KINDS.has(kind)) throw badRequest(`kind must be one of ${[...KINDS].join(', ')}`);
    where.push(`${a}content_kind = ${p(kind)}`);
    applied.kind = kind;
  }
  if (q.brc20 === '1' || q.brc20 === 'true') {
    where.push(`${a}brc20 IS NOT NULL`);
    applied.brc20 = '1';
  }
  if (q.news === '1' || q.news === 'true') {
    where.push(`${a}is_news`);
    applied.news = '1';
  }
  if (q.metadata === '1' || q.metadata === 'true') {
    where.push(`${a}metadata IS NOT NULL`);
    applied.metadata = '1';
  }

  for (const [key, col] of [['category', 'categories'], ['location', 'locations'], ['tag', 'tags']] as const) {
    const values = list(q[key]);
    if (values.length) {
      where.push(`${a}${col} @> ${p(values)}::text[]`);
      applied[key] = values;
    }
  }

  const mp = one(q.metaprotocol);
  if (mp) {
    where.push(`${a}metaprotocol = ${p(mp)}`);
    applied.metaprotocol = mp;
  }
  const mpc = one(q.metaprotocolContains);
  if (mpc) {
    where.push(`${a}metaprotocol ILIKE ${p(`%${escapeLike(mpc)}%`)}`);
    applied.metaprotocolContains = mpc;
  }
  const title = one(q.title);
  if (title) {
    where.push(`lower(${a}title) = lower(${p(title)})`);
    applied.title = title;
  }
  const text = one(q.q);
  if (text) {
    const like = p(`%${escapeLike(text)}%`);
    where.push(`(${a}title ILIKE ${like} OR ${a}metaprotocol ILIKE ${like} OR ${a}content_type ILIKE ${like} OR ${a}meta_json::text ILIKE ${like})`);
    applied.q = text;
  }
  const ct = one(q.contentType);
  if (ct) {
    // "text/html" matches "text/html;charset=utf-8"; "image/" matches every image type.
    const v = ct.toLowerCase();
    if (v.endsWith('/')) where.push(`lower(${a}content_type) LIKE ${p(`${escapeLike(v)}%`)}`);
    else where.push(`lower(split_part(${a}content_type, ';', 1)) = ${p(v.split(';')[0].trim())}`);
    applied.contentType = ct;
  }
  const address = one(q.address);
  if (address) {
    where.push(`${a}address = ${p(/^(gb|gbrt|tb)1/i.test(address) ? address.toLowerCase() : address)}`);
    applied.address = address;
  }
  const parent = one(q.parent);
  if (parent) {
    if (!RE_ID.test(parent.toLowerCase())) throw badRequest('parent must be an inscription id');
    where.push(`${a}parents @> ARRAY[${p(parent.toLowerCase())}]::text[]`);
    applied.parent = parent.toLowerCase();
  }
  const delegate = one(q.delegate);
  if (delegate) {
    if (!RE_ID.test(delegate.toLowerCase())) throw badRequest('delegate must be an inscription id');
    where.push(`${a}delegate = ${p(delegate.toLowerCase())}`);
    applied.delegate = delegate.toLowerCase();
  }

  const jubilee = jubileeHeight(chain);
  for (const charm of list(q.charm)) {
    if (!CHARM_FILTERS.has(charm)) throw badRequest(`charm must be one of ${[...CHARM_FILTERS].join(', ')}`);
    if (charm === 'cursed') where.push(`${a}curse IS NOT NULL AND ${a}genesis_height < ${p(jubilee)}`);
    if (charm === 'vindicated') where.push(`${a}curse IS NOT NULL AND ${a}genesis_height >= ${p(jubilee)}`);
    if (charm === 'blessed') where.push(`${a}curse IS NULL AND ${a}ord_number IS NOT NULL`);
    if (charm === 'reinscription') where.push(`${a}reinscription`);
    if (charm === 'lost') where.push(`${a}lost`);
    if (charm === 'unbound') where.push(`${a}curse = 'unrecognized_even_field'`);
    applied.charm = [...((applied.charm as string[]) ?? []), charm];
  }

  const dateFrom = one(q.dateFrom);
  const dateTo = one(q.dateTo);
  for (const [name, v, op] of [['dateFrom', dateFrom, '>='], ['dateTo', dateTo, '<=']] as const) {
    if (!v) continue;
    if (!ISO_DATE.test(v)) throw badRequest(`${name} must be a date (YYYY-MM-DD)`);
    where.push(`${a}event_date ${op} ${p(v)}::date`);
    applied[name] = v;
  }
  const from = timeParam(one(q.from), 'from');
  const to = timeParam(one(q.to), 'to', true);
  if (from !== null) { where.push(`${a}genesis_time >= ${p(from)}`); applied.from = String(q.from); }
  if (to !== null) { where.push(`${a}genesis_time <= ${p(to)}`); applied.to = String(q.to); }
  const hFrom = one(q.heightFrom);
  const hTo = one(q.heightTo);
  if (hFrom) { where.push(`${a}genesis_height >= ${p(intParam(hFrom, 0))}`); applied.heightFrom = hFrom; }
  if (hTo) { where.push(`${a}genesis_height <= ${p(intParam(hTo, 0))}`); applied.heightTo = hTo; }

  return { where, params, applied };
}

export const SORTS: Record<string, string> = {
  number: 'number',
  date: 'event_date',
  size: 'content_length',
  fee: 'genesis_fee',
};

/** ORDER BY clause for ?sort=number|date|size|fee&order=asc|desc. */
export function orderBy(q: FilterQuery, alias = ''): string {
  const a = alias ? `${alias}.` : '';
  const sortKey = one(q.sort) ?? 'number';
  const col = SORTS[sortKey];
  if (!col) throw badRequest(`sort must be one of ${Object.keys(SORTS).join(', ')}`);
  const dir = one(q.order) === 'asc' ? 'ASC' : 'DESC';
  if (col === 'number') return `${a}number ${dir}`;
  return `${a}${col} ${dir} NULLS LAST, ${a}number ${dir}`;
}

export interface CharmRow {
  curse?: string | null;
  reinscription?: boolean;
  lost?: boolean;
  genesis_height: number;
}

/** Charms that need no boost number (cards and lists). */
export function basicCharms(r: CharmRow, chain: ChainName): { name: string; icon: string }[] {
  const out: string[] = [];
  if (r.curse) out.push(r.genesis_height >= jubileeHeight(chain) ? 'vindicated' : 'cursed');
  if (r.reinscription) out.push('reinscription');
  if (r.curse === 'unrecognized_even_field') out.push('unbound');
  if (r.lost) out.push('lost');
  return out.map((name) => ({ name, icon: CHARM_ICONS[name] }));
}
