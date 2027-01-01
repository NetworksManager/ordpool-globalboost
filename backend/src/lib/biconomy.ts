/**
 * The BSTY market on Biconomy, an exchange that lists BSTY against USDT.
 *
 * Only Biconomy's public market data is read: the last price, the best bid and
 * ask, a day's volume and the order book. No key is used and no order is
 * placed. Buying there means having an account at the exchange, and the
 * explorer has no part in that: it shows the price and the way.
 *
 * API: GET /api/v3/tickers and /api/v3/depth at https://api.biconomy.com
 * (github.com/BiconomyOfficial/apidocs). Answers are {"code": 0, "data": ...}.
 */

export type Level = [price: number, amount: number];

export interface BstyMarket {
  /** False when the exchange could not be read or does not list the pair. */
  available: boolean;
  symbol: string;
  base: string;
  quote: string;
  /** Prices are in the quote currency (USDT) for one of the base (BSTY). */
  last: number | null;
  bid: number | null;
  ask: number | null;
  high: number | null;
  low: number | null;
  /** Traded in a day, in BSTY and in USDT. */
  volumeBase: number | null;
  volumeQuote: number | null;
  /** A day's price change as a fraction (0.05 is 5%). */
  change: number | null;
  /** Lowest asks first, highest bids first. */
  asks: Level[];
  bids: Level[];
  updatedAt: number;
  /** Why it is not available, in words. */
  note: string | null;
}

export interface BiconomyOptions {
  apiUrl: string;
  symbol: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export function normalizeLevels(v: unknown, ascending: boolean): Level[] {
  if (!Array.isArray(v)) return [];
  const out: Level[] = [];
  for (const row of v) {
    const price = Array.isArray(row) ? num(row[0]) : null;
    const amount = Array.isArray(row) ? num(row[1]) : null;
    if (price && amount) out.push([price, amount]);
  }
  return out.sort((a, b) => (ascending ? a[0] - b[0] : b[0] - a[0])).slice(0, 100);
}

export interface BookQuote {
  /** Base coins bought (or sold). */
  base: number;
  /** Quote coins spent (or received). */
  quote: number;
  average: number | null;
  /** The worst price reached. */
  worst: number | null;
  /** False when the book ran out before the whole amount was matched. */
  filled: boolean;
}

/**
 * What a market order would get from an order book, before fees: spend
 * `quoteAmount` against the asks, lowest first. A thin book shows here as a
 * poor average price or an order that cannot be filled.
 */
export function quoteBuy(asks: Level[], quoteAmount: number): BookQuote {
  let left = quoteAmount;
  let base = 0;
  let worst: number | null = null;
  for (const [price, amount] of asks) {
    if (left <= 0) break;
    const take = Math.min(amount, left / price);
    base += take;
    left -= take * price;
    worst = price;
  }
  const quote = quoteAmount - Math.max(0, left);
  return { base, quote, average: base > 0 ? quote / base : null, worst, filled: left <= quoteAmount * 1e-9 };
}

/** The other way round: sell `baseAmount` into the bids, highest first. */
export function quoteSell(bids: Level[], baseAmount: number): BookQuote {
  let left = baseAmount;
  let quote = 0;
  let worst: number | null = null;
  for (const [price, amount] of bids) {
    if (left <= 0) break;
    const take = Math.min(amount, left);
    quote += take * price;
    left -= take;
    worst = price;
  }
  const base = baseAmount - Math.max(0, left);
  return { base, quote, average: base > 0 ? quote / base : null, worst, filled: left <= baseAmount * 1e-9 };
}

export class Biconomy {
  private readonly fetch: typeof fetch;
  private readonly now: () => number;
  private readonly base: string;
  private cached: { until: number; value: Promise<BstyMarket> } | null = null;

  constructor(private readonly o: BiconomyOptions) {
    this.fetch = o.fetch ?? fetch;
    this.now = o.now ?? Date.now;
    this.base = o.apiUrl.replace(/\/+$/, '');
  }

  private async data(path: string): Promise<unknown> {
    const res = await this.fetch(`${this.base}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(this.o.timeoutMs ?? 10_000), redirect: 'error' });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const json = (await res.json()) as { code?: unknown; data?: unknown };
    if (json?.code !== 0) throw new Error(`code ${String(json?.code)}`);
    return json.data;
  }

  private empty(note: string): BstyMarket {
    const [base = '', quote = ''] = this.o.symbol.split('_');
    return { available: false, symbol: this.o.symbol, base, quote, last: null, bid: null, ask: null, high: null, low: null, volumeBase: null, volumeQuote: null, change: null, asks: [], bids: [], updatedAt: Math.floor(this.now() / 1000), note };
  }

  private async read(): Promise<BstyMarket> {
    let tickers: unknown;
    try {
      tickers = await this.data('/api/v3/tickers');
    } catch {
      return this.empty('The exchange could not be read just now.');
    }
    const t = (Array.isArray(tickers) ? tickers : []).find((x): x is Record<string, unknown> => !!x && typeof x === 'object' && (x as { symbol?: unknown }).symbol === this.o.symbol);
    if (!t) return this.empty(`The exchange does not list ${this.o.symbol.replace('_', '/')} right now.`);
    // A price without the book is still worth showing.
    const depth = (await this.data(`/api/v3/depth?symbol=${encodeURIComponent(this.o.symbol)}&limit=100`).catch(() => null)) as { asks?: unknown; bids?: unknown } | null;
    const raw = Number(t.change);
    return {
      ...this.empty(''),
      available: true,
      last: num(t.last),
      bid: num(t.buy),
      ask: num(t.sell),
      high: num(t.high),
      low: num(t.low),
      volumeBase: num(t.vol),
      volumeQuote: num(t.deal),
      change: Number.isFinite(raw) && t.change !== '' && t.change !== null ? raw : null,
      asks: normalizeLevels(depth?.asks, true),
      bids: normalizeLevels(depth?.bids, false),
      note: null,
    };
  }

  /** The market now. Asked at most every thirty seconds; a failure is kept for ten. */
  market(): Promise<BstyMarket> {
    if (this.cached && this.cached.until > this.now()) return this.cached.value;
    const value = this.read();
    const entry = { until: this.now() + 30_000, value };
    this.cached = entry;
    void value.then((m) => {
      if (!m.available) entry.until = this.now() + 10_000;
    });
    return value;
  }
}
