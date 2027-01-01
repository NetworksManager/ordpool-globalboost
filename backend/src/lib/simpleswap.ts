/**
 * SimpleSwap, as the explorer uses it: a swap service run by a third party.
 *
 * The explorer passes requests on to SimpleSwap's public API (v3) and adds the
 * operator's affiliate key on the way, so the key never reaches a browser.
 * That is all it does. It holds no coins: a person sends their coins to a
 * deposit address that SimpleSwap gives, and SimpleSwap pays out to the
 * address the person typed. Whoever uses it trusts SimpleSwap, not the
 * explorer, with the swap.
 *
 * The API: https://api.simpleswap.io/v3, key in the x-api-key header. Answers
 * come as {"result": ..., "traceId": "..."}. Requests and the fields read here
 * follow SimpleSwap's API reference (https://api.simpleswap.io/docs); answers
 * are still read leniently (camelCase or snake_case), so a renamed field shows
 * as a gap on the page and not as a crash.
 */

/** A failure that can be shown. `status` is what the explorer's API answers with. */
export class ProviderError extends Error {
  constructor(public status: number, message: string, public upstream?: number) {
    super(message);
  }
}

export interface SwapCurrency {
  ticker: string;
  network: string;
  name: string;
  isFiat: boolean;
  /** The network asks for a memo, tag or payment id next to the address. */
  hasExtraId: boolean;
  /** What that extra id is called there ("Memo", "Destination tag"). */
  extraIdName: string | null;
  precision: number | null;
  /** Regular expressions SimpleSwap publishes for a valid address and extra id. */
  addressRegex: string | null;
  extraIdRegex: string | null;
  warningsFrom: string[];
  warningsTo: string[];
}

export interface SwapEstimate {
  /** What arrives, as SimpleSwap estimates it now. Null when the amount is outside the range. */
  estimatedAmount: string | null;
  /** Set for fixed-rate estimates: pass it back when creating the exchange. */
  rateId: string | null;
  validUntil: string | null;
  min: string | null;
  max: string | null;
  /** Why there is no estimate, in words. */
  note: string | null;
}

export interface SwapExchange {
  id: string;
  status: string;
  type: string | null;
  from: { ticker: string; network: string; amount: string | null; /** Where the person sends their coins. */ depositAddress: string | null; depositExtraId: string | null; tx: string | null };
  to: { ticker: string; network: string; amount: string | null; address: string | null; extraId: string | null; tx: string | null };
  refundAddress: string | null;
  refundExtraId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  validUntil: string | null;
  /** Fiat exchanges: the payment provider's page the person has to go to. */
  redirectUrl: string | null;
}

export interface EstimateQuery {
  from: CurrencyId;
  to: CurrencyId;
  amount: string;
  fixed: boolean;
}

export interface CreateRequest extends EstimateQuery {
  addressTo: string;
  extraIdTo?: string;
  refundAddress?: string;
  refundExtraId?: string;
  rateId?: string | null;
}

export interface CurrencyId {
  ticker: string;
  network: string;
}

/** Statuses after which nothing more happens. */
export const FINAL_STATUSES = ['finished', 'failed', 'refunded', 'expired'];

const TICKER = /^[a-z0-9._-]{1,40}$/;
const AMOUNT = /^\d{1,24}(\.\d{1,24})?$/;

/** "btc:btc" or "usdt:eth": ticker and network, as the currency list names them. */
export function parseCurrencyId(text: unknown): CurrencyId {
  const [ticker, network, ...rest] = typeof text === 'string' ? text.trim().toLowerCase().split(':') : [];
  if (!ticker || !network || rest.length || !TICKER.test(ticker) || !TICKER.test(network)) {
    throw new ProviderError(400, 'Name a currency as ticker:network, for example btc:btc or usdt:eth.');
  }
  return { ticker, network };
}

export function parseAmount(text: unknown): string {
  const t = typeof text === 'string' ? text.trim().replace(/,/g, '') : typeof text === 'number' ? String(text) : '';
  if (!AMOUNT.test(t) || !(Number(t) > 0)) throw new ProviderError(400, 'Enter an amount, for example 0.5.');
  return t;
}

/** An address or memo as typed: printable, of a sensible length. The provider checks the rest. */
export function parseAddressText(text: unknown, what: string, required: boolean): string {
  const t = typeof text === 'string' ? text.trim() : '';
  if (!t) {
    if (required) throw new ProviderError(400, `Enter ${what}.`);
    return '';
  }
  if (t.length > 200 || /[\s\u0000-\u001f\u007f<>"'`\\]/.test(t)) throw new ProviderError(400, `${what[0].toUpperCase()}${what.slice(1)} does not look right.`);
  return t;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
/** The first of several spellings of a field that is there. */
const pick = (o: Json, ...names: string[]): unknown => {
  for (const n of names) if (o[n] !== undefined && o[n] !== null) return o[n];
  return null;
};
const str = (v: unknown, max = 300): string | null => (typeof v === 'string' && v !== '' ? v.slice(0, max) : typeof v === 'number' && Number.isFinite(v) ? String(v) : null);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x, 400)).filter((x): x is string => !!x).slice(0, 5) : typeof v === 'string' && v ? [v.slice(0, 400)] : []);

export function normalizeCurrency(v: unknown): SwapCurrency | null {
  if (!isObject(v)) return null;
  const ticker = str(pick(v, 'ticker', 'symbol'))?.toLowerCase();
  const network = str(pick(v, 'network'))?.toLowerCase();
  if (!ticker || !network || !TICKER.test(ticker) || !TICKER.test(network)) return null;
  // A currency SimpleSwap has switched off is not offered.
  if (v.enabled === false) return null;
  const hasExtra = pick(v, 'hasExtraId', 'has_extra_id');
  const extraName = str(pick(v, 'extraId', 'extra_id'), 40);
  // hasExtraId decides; the label alone only counts when the flag is missing.
  const hasExtraId = typeof hasExtra === 'boolean' ? hasExtra : !!extraName;
  return {
    ticker,
    network,
    name: str(pick(v, 'name'), 80) ?? ticker.toUpperCase(),
    isFiat: pick(v, 'isFiat', 'is_fiat') === true,
    hasExtraId,
    extraIdName: hasExtraId ? extraName : null,
    precision: typeof v.precision === 'number' && Number.isInteger(v.precision) && v.precision >= 0 && v.precision <= 30 ? v.precision : null,
    addressRegex: str(pick(v, 'validationAddress', 'validation_address'), 500),
    extraIdRegex: str(pick(v, 'validationExtra', 'validation_extra'), 500),
    warningsFrom: list(pick(v, 'warningsFrom', 'warnings_from')),
    warningsTo: list(pick(v, 'warningsTo', 'warnings_to')),
  };
}

/** Destinations of one currency. The API answers with {"btc:btc": ["eth:eth", ...]} or with the bare list. */
export function normalizePairs(v: unknown, of: CurrencyId): string[] {
  const key = `${of.ticker}:${of.network}`;
  const raw = Array.isArray(v) ? v : isObject(v) ? (v[key] ?? Object.values(v)[0]) : [];
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === 'string' && /^[a-z0-9._-]{1,40}:[a-z0-9._-]{1,40}$/.test(x));
}

export function normalizeEstimate(v: unknown): Pick<SwapEstimate, 'estimatedAmount' | 'rateId' | 'validUntil'> {
  if (isObject(v)) {
    return { estimatedAmount: str(pick(v, 'estimatedAmount', 'estimated_amount', 'amount')), rateId: str(pick(v, 'rateId', 'rate_id')), validUntil: str(pick(v, 'validUntil', 'valid_until')) };
  }
  return { estimatedAmount: str(v), rateId: null, validUntil: null };
}

export function normalizeRange(v: unknown): Pick<SwapEstimate, 'min' | 'max'> {
  return isObject(v) ? { min: str(v.min), max: str(v.max) } : { min: null, max: null };
}

export function normalizeExchange(v: unknown): SwapExchange {
  if (!isObject(v)) throw new ProviderError(502, 'SimpleSwap answered with something the explorer cannot read.');
  const id = str(pick(v, 'publicId', 'public_id', 'id'), 64);
  if (!id) throw new ProviderError(502, 'SimpleSwap answered without an exchange id.');
  return {
    id,
    status: str(v.status, 40)?.toLowerCase() ?? 'unknown',
    type: str(v.type, 20),
    from: {
      ticker: str(pick(v, 'tickerFrom', 'ticker_from', 'currency_from'), 40)?.toLowerCase() ?? '',
      network: str(pick(v, 'networkFrom', 'network_from'), 40)?.toLowerCase() ?? '',
      // expectedAmount is what was asked for when the exchange was made (the amount to send, as
      // this client never asks in reverse); amountFrom is what has arrived, and is empty before that.
      amount: positive(pick(v, 'expectedAmount', 'expected_amount')) ?? positive(pick(v, 'amountFrom', 'amount_from')),
      depositAddress: str(pick(v, 'addressFrom', 'address_from', 'deposit_address')),
      depositExtraId: str(pick(v, 'extraIdFrom', 'extra_id_from')),
      tx: str(pick(v, 'txFrom', 'tx_from')),
    },
    to: {
      ticker: str(pick(v, 'tickerTo', 'ticker_to', 'currency_to'), 40)?.toLowerCase() ?? '',
      network: str(pick(v, 'networkTo', 'network_to'), 40)?.toLowerCase() ?? '',
      amount: positive(pick(v, 'amountTo', 'amount_to')),
      address: str(pick(v, 'addressTo', 'address_to')),
      extraId: str(pick(v, 'extraIdTo', 'extra_id_to')),
      tx: str(pick(v, 'txTo', 'tx_to')),
    },
    refundAddress: str(pick(v, 'userRefundAddress', 'user_refund_address')),
    refundExtraId: str(pick(v, 'userRefundExtraId', 'user_refund_extra_id')),
    createdAt: str(pick(v, 'createdAt', 'created_at', 'timestamp')),
    updatedAt: str(pick(v, 'updatedAt', 'updated_at')),
    validUntil: str(pick(v, 'validUntil', 'valid_until')),
    redirectUrl: safeUrl(pick(v, 'redirectUrl', 'redirect_url')),
  };
}

/** An amount that is there and more than nothing ("0" and "" before a deposit count as not there). */
function positive(v: unknown): string | null {
  const s = str(v, 60);
  return s && Number(s) > 0 ? s : null;
}

/** Only https links are passed on to a page. */
function safeUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export interface SimpleSwapOptions {
  apiUrl: string;
  apiKey: string;
  fiatApiKey?: string;
  timeoutMs?: number;
  /** For tests. */
  fetch?: typeof fetch;
  now?: () => number;
}

interface Call {
  query?: Record<string, string>;
  body?: unknown;
  fiat?: boolean;
  clientIp?: string | null;
}

/** Remembers an answer for a while, and a failure not at all. */
class Cache {
  private store = new Map<string, { until: number; value: Promise<unknown> }>();
  constructor(private now: () => number, private max = 400) {}
  get<T>(key: string, ttlMs: number, make: () => Promise<T>): Promise<T> {
    const hit = this.store.get(key);
    if (hit && hit.until > this.now()) return hit.value as Promise<T>;
    if (this.store.size >= this.max) this.store.delete(this.store.keys().next().value!);
    const value = make();
    this.store.set(key, { until: this.now() + ttlMs, value });
    value.catch(() => this.store.get(key)?.value === value && this.store.delete(key));
    return value;
  }
}

export class SimpleSwap {
  private readonly fetch: typeof fetch;
  private readonly now: () => number;
  private readonly cache: Cache;
  private readonly base: string;

  constructor(private readonly o: SimpleSwapOptions) {
    this.fetch = o.fetch ?? fetch;
    this.now = o.now ?? Date.now;
    this.cache = new Cache(this.now);
    this.base = o.apiUrl.replace(/\/+$/, '');
  }

  /** Crypto to crypto swaps are set up. */
  get enabled(): boolean {
    return !!this.o.apiKey;
  }

  /** Swaps that start or end in money from a card or a bank are set up. */
  get fiatEnabled(): boolean {
    return !!this.o.fiatApiKey;
  }

  private key(fiat: boolean): string {
    const key = fiat ? this.o.fiatApiKey : this.o.apiKey;
    if (!key) throw new ProviderError(501, fiat ? 'Card and bank payments through SimpleSwap are not set up on this explorer.' : 'Swaps through SimpleSwap are not set up on this explorer.');
    return key;
  }

  /** The operator's keys must never show up in anything that leaves the server. */
  private clean(text: string): string {
    let out = text;
    for (const k of [this.o.apiKey, this.o.fiatApiKey]) if (k) out = out.split(k).join('[key]');
    return out.replace(/\s+/g, ' ').trim().slice(0, 300);
  }

  private async call(method: 'GET' | 'POST', path: string, c: Call = {}): Promise<unknown> {
    const key = this.key(!!c.fiat);
    const url = new URL(`${this.base}${path}`);
    for (const [k, v] of Object.entries(c.query ?? {})) url.searchParams.set(k, v);
    const headers: Record<string, string> = { accept: 'application/json', 'x-api-key': key };
    if (c.body !== undefined) headers['content-type'] = 'application/json';
    if (c.clientIp) headers['x-client-ip'] = c.clientIp;
    let res: Response;
    let text: string;
    try {
      res = await this.fetch(url, { method, headers, body: c.body === undefined ? undefined : JSON.stringify(c.body), signal: AbortSignal.timeout(this.o.timeoutMs ?? 15_000), redirect: 'error' });
      text = await res.text();
    } catch {
      // The error of a failed request can name the URL. Nothing of it is passed on.
      throw new ProviderError(502, 'SimpleSwap could not be reached. Try again in a moment.');
    }
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* handled below */
    }
    const said = isObject(json) ? str(pick(json, 'message', 'description', 'error'), 400) : null;
    const failed = !res.ok || (isObject(json) && (json.error === true || (typeof json.error === 'string' && !('result' in json))));
    if (failed) {
      const status = res.ok ? 400 : res.status;
      const message = said ? this.clean(said) : null;
      if (status === 401 || status === 403) throw new ProviderError(502, "SimpleSwap did not accept this explorer's API key. The operator has to check it.", status);
      if (status === 404) throw new ProviderError(404, message ?? 'SimpleSwap does not have that pair or exchange.', status);
      if (status === 422) throw new ProviderError(422, message ?? 'The amount is outside what SimpleSwap takes for this pair.', status);
      if (status === 429) throw new ProviderError(503, 'SimpleSwap is limiting requests right now. Try again in a minute.', status);
      if (status >= 500) throw new ProviderError(502, 'SimpleSwap has a problem right now. Try again in a moment.', status);
      throw new ProviderError(400, message ?? 'SimpleSwap did not accept the request.', status);
    }
    if (json === null && text) throw new ProviderError(502, 'SimpleSwap answered with something the explorer cannot read.');
    return isObject(json) && 'result' in json ? json.result : json;
  }

  /** Every currency, with fiat ones added when the fiat key is set. Kept for ten minutes. */
  currencies(): Promise<SwapCurrency[]> {
    return this.cache.get('currencies', 10 * 60_000, async () => {
      const read = async (fiat: boolean) => {
        const raw = await this.call('GET', '/v3/currencies', { fiat });
        return (Array.isArray(raw) ? raw : []).map(normalizeCurrency).filter((c): c is SwapCurrency => !!c);
      };
      const crypto = (await read(false)).filter((c) => !c.isFiat);
      // A broken fiat key must not take crypto swaps down with it.
      const fiat = this.fiatEnabled ? (await read(true).catch(() => [])).filter((c) => c.isFiat) : [];
      const seen = new Set<string>();
      return [...crypto, ...fiat].filter((c) => {
        const id = `${c.ticker}:${c.network}`;
        return seen.has(id) ? false : (seen.add(id), true);
      });
    });
  }

  private async isFiat(...ids: CurrencyId[]): Promise<boolean> {
    if (!this.fiatEnabled) return false;
    const all = await this.currencies();
    return ids.some((id) => all.some((c) => c.isFiat && c.ticker === id.ticker && c.network === id.network));
  }

  /** What a currency can be swapped to, as "ticker:network". */
  async pairs(of: CurrencyId, fixed: boolean): Promise<string[]> {
    const fiat = await this.isFiat(of);
    return this.cache.get(`pairs:${of.ticker}:${of.network}:${fixed}`, 5 * 60_000, async () =>
      normalizePairs(await this.call('GET', `/v3/pairs/${encodeURIComponent(of.ticker)}/${encodeURIComponent(of.network)}`, { query: { fixed: String(fixed) }, fiat }), of));
  }

  private pairQuery(q: EstimateQuery): Record<string, string> {
    return { fixed: String(q.fixed), tickerFrom: q.from.ticker, tickerTo: q.to.ticker, networkFrom: q.from.network, networkTo: q.to.network, reverse: 'false' };
  }

  /** What would arrive for an amount, with the smallest and largest amount the pair takes. */
  async estimate(q: EstimateQuery): Promise<SwapEstimate> {
    const fiat = await this.isFiat(q.from, q.to);
    const query = this.pairQuery(q);
    const range = await this.cache.get(`range:${JSON.stringify(query)}`, 60_000, async () => normalizeRange(await this.call('GET', '/v3/ranges', { query, fiat })));
    try {
      return { ...normalizeEstimate(await this.call('GET', '/v3/estimates', { query: { ...query, amount: q.amount }, fiat })), ...range, note: null };
    } catch (err) {
      // Too little or too much is an answer, not a failure: the range says what would work.
      if (err instanceof ProviderError && err.status === 422) return { estimatedAmount: null, rateId: null, validUntil: null, ...range, note: err.message };
      throw err;
    }
  }

  /** Starts an exchange. SimpleSwap answers with the address to send the coins to. */
  async create(r: CreateRequest, clientIp?: string | null): Promise<SwapExchange> {
    const fiat = await this.isFiat(r.from, r.to);
    // Optional fields are left out when there is nothing to say (JSON drops undefined). No customFee:
    // the commission is the one set for the key in SimpleSwap's partner dashboard.
    const body = {
      fixed: r.fixed,
      tickerFrom: r.from.ticker,
      tickerTo: r.to.ticker,
      amount: r.amount,
      networkFrom: r.from.network,
      networkTo: r.to.network,
      reverse: false,
      addressTo: r.addressTo,
      extraIdTo: r.extraIdTo || undefined,
      userRefundAddress: r.refundAddress || undefined,
      userRefundExtraId: r.refundExtraId || undefined,
      rateId: r.rateId || undefined,
    };
    const made = normalizeExchange(await this.call('POST', '/v3/exchanges', { body, fiat, clientIp }));
    // The amount to send is the one just asked for, should the answer leave it out.
    if (!made.from.amount) made.from.amount = r.amount;
    this.remember(made.id, fiat);
    return made;
  }

  /**
   * One exchange made with this explorer's keys. Asked at most every five seconds.
   *
   * An exchange belongs to the key that made it: the plain key for coin to coin, the fiat (or
   * all types) key when a card or bank payment is part of it. The id does not say which, so the
   * key that made it is remembered while this process runs, and tried first. After a restart,
   * or for an id from elsewhere, the plain key is tried and then the other one.
   */
  exchange(id: string): Promise<SwapExchange> {
    return this.cache.get(`exchange:${id}`, 5_000, async () => {
      const path = `/v3/exchanges/${encodeURIComponent(id)}`;
      const first = this.madeWithFiat.get(id) === true && this.fiatEnabled;
      try {
        return normalizeExchange(await this.call('GET', path, { fiat: first }));
      } catch (err) {
        // "Not found", "not yours" and "bad request" can all mean: made with the other key.
        const other = err instanceof ProviderError && [400, 403, 404, 501].includes(err.upstream ?? err.status);
        if (!other || !this.fiatEnabled || !this.o.apiKey) throw err;
        const found = normalizeExchange(await this.call('GET', path, { fiat: !first }));
        this.remember(id, !first);
        return found;
      }
    });
  }

  /** Which key made which exchange. Bounded: the oldest are forgotten first. */
  private madeWithFiat = new Map<string, boolean>();
  private remember(id: string, fiat: boolean): void {
    this.madeWithFiat.delete(id);
    this.madeWithFiat.set(id, fiat);
    if (this.madeWithFiat.size > 5000) this.madeWithFiat.delete(this.madeWithFiat.keys().next().value as string);
  }
}
