/**
 * Getting BSTY: shared types and small helpers for the /swap page and its
 * widgets. Nothing here touches a key or a coin. See docs/SWAP.md.
 */

// ---- Atomic swaps: the notice board for offers made in GlobalBoost Burner ----

export const BOARD_COINS = {
  bsty: { ticker: 'BSTY', name: 'GlobalBoost' },
  btc: { ticker: 'BTC', name: 'Bitcoin' },
  ltc: { ticker: 'LTC', name: 'Litecoin' },
  doge: { ticker: 'DOGE', name: 'Dogecoin' },
} as const;
export type BoardNet = keyof typeof BOARD_COINS;
export const OTHER_COINS: BoardNet[] = ['btc', 'ltc', 'doge'];
export const isBoardNet = (v: unknown): v is BoardNet => typeof v === 'string' && Object.hasOwn(BOARD_COINS, v);

export interface BoardSide {
  net: BoardNet;
  ticker: string;
  name: string;
  /** In the coin's smallest unit: a hundred-millionth of a coin on all four networks. */
  amount: number;
}

export interface BoardOffer {
  id: number;
  status: 'open' | 'closed';
  hash: string;
  /** What the maker locks, and whoever takes the offer gets. */
  give: BoardSide;
  /** What the maker asks for, and whoever takes the offer locks. */
  want: BoardSide;
  /** Unix seconds. */
  expires: number;
  takerWindow: number;
  gap: number;
  createdAt: string;
  answers: number;
  /** The offer as the burner wrote it. */
  offer: string;
  open?: boolean;
}

export interface BoardAnswer {
  id: number;
  answer: string;
  createdAt: string;
  takerRefund: number;
  usable: boolean;
}

const UNITS = 100_000_000;

/** An amount in smallest units as coins, without trailing zeros: 50000000000 is "500", 25000 is "0.00025". */
export function coins(units: number, maxDecimals = 8): string {
  if (!Number.isFinite(units)) return '–';
  const whole = Math.floor(Math.abs(units) / UNITS);
  const frac = String(Math.round(Math.abs(units) % UNITS)).padStart(8, '0').slice(0, maxDecimals).replace(/0+$/, '');
  return `${units < 0 ? '-' : ''}${whole.toLocaleString('en-US')}${frac ? `.${frac}` : ''}`;
}

/** A number with as many decimals as it takes to show `digits` significant ones, and no exponent. */
export function plain(n: number, digits = 4): string {
  if (!Number.isFinite(n) || n === 0) return '0';
  const decimals = Math.min(12, Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(n)))));
  return n.toLocaleString('en-US', { maximumFractionDigits: decimals });
}

/** The side of an offer that is not BSTY, and the side that is. */
export function sides(o: Pick<BoardOffer, 'give' | 'want'>): { bsty: BoardSide; other: BoardSide; makerSellsBsty: boolean } {
  const makerSellsBsty = o.give.net === 'bsty';
  return makerSellsBsty ? { bsty: o.give, other: o.want, makerSellsBsty } : { bsty: o.want, other: o.give, makerSellsBsty };
}

/** How many BSTY one whole coin of the other side is worth in an offer. */
export function bstyPerCoin(o: Pick<BoardOffer, 'give' | 'want'>): number {
  const { bsty, other } = sides(o);
  return bsty.amount / other.amount;
}

/** "1 BTC = 2,000,000 BSTY" */
export function rateText(o: Pick<BoardOffer, 'give' | 'want'>): string {
  return `1 ${sides(o).other.ticker} = ${plain(bstyPerCoin(o))} BSTY`;
}

/** What somebody who takes the offer does, in their words. */
export function takerSummary(o: Pick<BoardOffer, 'give' | 'want'>): { pay: string; get: string } {
  return { pay: `${coins(o.want.amount)} ${o.want.ticker}`, get: `${coins(o.give.amount)} ${o.give.ticker}` };
}

/** "3 days", "5 hours", "12 minutes", or "ended". */
export function timeLeft(until: number, now = Date.now() / 1000): string {
  const s = until - now;
  if (s <= 0) return 'ended';
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (s >= 2 * 86400) return unit(Math.floor(s / 86400), 'day');
  if (s >= 3600) return unit(Math.floor(s / 3600), 'hour');
  return unit(Math.max(1, Math.floor(s / 60)), 'minute');
}

export const hours = (seconds: number) => `${Math.round(seconds / 3600)} hours`;

// ---- SimpleSwap: a third party swaps ----

export interface SwapCurrency {
  ticker: string;
  network: string;
  name: string;
  isFiat: boolean;
  hasExtraId: boolean;
  extraIdName: string | null;
  precision: number | null;
  addressRegex: string | null;
  extraIdRegex: string | null;
  warningsFrom: string[];
  warningsTo: string[];
}

export interface SwapEstimate {
  estimatedAmount: string | null;
  rateId: string | null;
  validUntil: string | null;
  min: string | null;
  max: string | null;
  note: string | null;
}

export interface SwapExchange {
  id: string;
  status: string;
  type: string | null;
  from: { ticker: string; network: string; amount: string | null; depositAddress: string | null; depositExtraId: string | null; tx: string | null };
  to: { ticker: string; network: string; amount: string | null; address: string | null; extraId: string | null; tx: string | null };
  refundAddress: string | null;
  refundExtraId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  validUntil: string | null;
  redirectUrl: string | null;
}

export const currencyId = (c: Pick<SwapCurrency, 'ticker' | 'network'>) => `${c.ticker}:${c.network}`;

/** "USDT on ETH", or just "BTC" when the coin lives on its own network. */
export function currencyLabel(c: Pick<SwapCurrency, 'ticker' | 'network'>): string {
  const t = c.ticker.toUpperCase();
  return c.network === c.ticker ? t : `${t} on ${c.network.toUpperCase()}`;
}

/**
 * Currencies that match what somebody typed: the exact ticker first, then
 * tickers that start with it, then names and networks that contain it.
 */
export function searchCurrencies(list: SwapCurrency[], text: string, limit = 40): SwapCurrency[] {
  const q = text.trim().toLowerCase();
  if (!q) return list.slice(0, limit);
  const rank = (c: SwapCurrency): number => {
    const id = currencyId(c);
    if (id === q || (c.ticker === q && c.network === c.ticker)) return 0;
    if (c.ticker === q) return 1;
    if (c.ticker.startsWith(q)) return 2;
    if (c.name.toLowerCase().startsWith(q)) return 3;
    if (c.name.toLowerCase().includes(q) || c.network.includes(q) || id.includes(q)) return 4;
    return 9;
  };
  return list
    .map((c, i) => ({ c, r: rank(c), i }))
    .filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.c);
}

/** Whether an address fits the pattern the swap service publishes for a currency. No pattern: no opinion. */
export function fitsPattern(value: string, pattern: string | null): boolean | null {
  if (!pattern || pattern.length > 500) return null;
  try {
    const m = new RegExp(pattern).exec(value);
    return !!m && m.index === 0 && m[0].length === value.length;
  } catch {
    return null;
  }
}

export const FINAL_STATUSES = ['finished', 'failed', 'refunded', 'expired'];
export const isFinal = (status: string) => FINAL_STATUSES.includes(status);

/** Where an exchange stands, in words, and how to colour it. */
export function statusInfo(status: string): { text: string; tone: '' | 'green' | 'amber' | 'red' | 'navy'; step: number } {
  switch (status) {
    case 'waiting': return { text: 'Waiting for your deposit', tone: 'amber', step: 0 };
    case 'confirming': return { text: 'Deposit seen, waiting for confirmations', tone: 'navy', step: 1 };
    case 'verifying': return { text: 'Being checked by the swap service', tone: 'amber', step: 1 };
    case 'exchanging': return { text: 'Being exchanged', tone: 'navy', step: 2 };
    case 'sending': return { text: 'On its way to your address', tone: 'navy', step: 3 };
    case 'finished': return { text: 'Done', tone: 'green', step: 4 };
    case 'refunded': return { text: 'Refunded', tone: '', step: 4 };
    case 'expired': return { text: 'Expired: no deposit arrived in time', tone: '', step: 0 };
    case 'failed': return { text: 'Failed: write to the swap service with the id', tone: 'red', step: 0 };
    default: return { text: status || 'Unknown', tone: '', step: 0 };
  }
}

// ---- What this browser remembers (public things only: ids and manage codes) ----

export interface SavedOffer { id: number; token: string; hash: string }
export interface SavedExchange { id: string; from: string; to: string; amount: string; at: number }

const OFFERS_KEY = 'ordpool.swap.offers';
const EXCHANGES_KEY = 'ordpool.swap.exchanges';

interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void }
const storage = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

function readList<T>(key: string, ok: (v: unknown) => v is T, store = storage()): T[] {
  try {
    const v: unknown = JSON.parse(store?.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter(ok) : [];
  } catch {
    return [];
  }
}
function writeList<T>(key: string, list: T[], store = storage()): void {
  try {
    store?.setItem(key, JSON.stringify(list.slice(0, 50)));
  } catch {
    /* private mode: the page still shows the codes once */
  }
}

const isSavedOffer = (v: unknown): v is SavedOffer => !!v && typeof v === 'object' && Number.isSafeInteger((v as SavedOffer).id) && typeof (v as SavedOffer).token === 'string';
const isSavedExchange = (v: unknown): v is SavedExchange => !!v && typeof v === 'object' && typeof (v as SavedExchange).id === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test((v as SavedExchange).id);

export const savedOffers = (store?: Store | null) => readList(OFFERS_KEY, isSavedOffer, store ?? storage());
export function saveOffer(o: SavedOffer, store?: Store | null): SavedOffer[] {
  const list = [o, ...savedOffers(store).filter((x) => x.id !== o.id)];
  writeList(OFFERS_KEY, list, store ?? storage());
  return list;
}
export function forgetOffer(id: number, store?: Store | null): SavedOffer[] {
  const list = savedOffers(store).filter((x) => x.id !== id);
  writeList(OFFERS_KEY, list, store ?? storage());
  return list;
}

export const savedExchanges = (store?: Store | null) => readList(EXCHANGES_KEY, isSavedExchange, store ?? storage());
export function saveExchange(e: SavedExchange, store?: Store | null): SavedExchange[] {
  const list = [e, ...savedExchanges(store).filter((x) => x.id !== e.id)];
  writeList(EXCHANGES_KEY, list, store ?? storage());
  return list;
}
export function forgetExchange(id: string, store?: Store | null): SavedExchange[] {
  const list = savedExchanges(store).filter((x) => x.id !== id);
  writeList(EXCHANGES_KEY, list, store ?? storage());
  return list;
}

// ---- The BSTY market on an exchange ----

export type Level = [price: number, amount: number];
export interface BookQuote { base: number; quote: number; average: number | null; worst: number | null; filled: boolean }

export interface BstyMarket {
  exchange: string;
  tradeUrl: string;
  available: boolean;
  symbol: string;
  base: string;
  quote: string;
  last: number | null;
  bid: number | null;
  ask: number | null;
  high: number | null;
  low: number | null;
  volumeBase: number | null;
  volumeQuote: number | null;
  change: number | null;
  asks: Level[];
  bids: Level[];
  depth: { askBase: number; bidBase: number };
  updatedAt: number;
  note: string | null;
  buy: BookQuote | null;
  sell: BookQuote | null;
}

/** The gap between the best ask and the best bid, as a fraction of the ask. Wide means few people are trading. */
export function spread(m: Pick<BstyMarket, 'bid' | 'ask'>): number | null {
  return m.bid && m.ask && m.ask > 0 ? (m.ask - m.bid) / m.ask : null;
}

// ---- Which way to go ----

export type Via = 'desk' | 'atomic' | 'simpleswap' | 'biconomy';
export type Have = 'btc' | 'ltc' | 'doge' | 'usdt' | 'other' | 'card';

export interface Plan {
  via: Via;
  /** One line that says what this way is. */
  title: string;
  steps: string[];
  /** When the way starts at SimpleSwap: what to swap into there. */
  swapTo?: string;
  /** The treasury desk: opened on a card payment or on a coin. */
  pay?: 'card' | 'coin';
  /** A way that exists, listed last, and never the suggested one. */
  optional?: boolean;
}

export interface Ways {
  simpleswap: boolean;
  fiat: boolean;
  biconomy: boolean;
  board: boolean;
  /** The treasury desk, when the operator runs one. `intake` is the coin it is paid in ("ltc:ltc"). */
  desk?: { name: string; intake: string; card: boolean } | null;
}

/**
 * The ways from what somebody has to BSTY, the suggested one first.
 *
 * With BTC, LTC or DOGE the person to person swap comes first: it trusts
 * nobody. For everything else, and above all for a card, the treasury desk
 * comes first when the operator runs one: it has the fewest steps, and says
 * plainly that the buyer pays first. The exchange is always last and marked
 * optional. `on` says what the operator has switched on.
 */
export function plansFor(have: Have, on: Ways): Plan[] {
  const out: Plan[] = [];
  const direct = have === 'btc' || have === 'ltc' || have === 'doge';
  const ticker = have.toUpperCase();
  if (on.board && direct) {
    out.push({ via: 'atomic', title: `Swap ${ticker} for BSTY with another person, nobody in between`, steps: ['Open GlobalBoost Burner and put some of your ' + ticker + ' in it.', 'Take an offer from the board, or make your own.', 'Both wallets lock, and one secret opens both locks. You end up with BSTY in the burner.'] });
  }
  const desk = on.desk ?? null;
  // The desk is paid through a swap into its own coin, so that coin itself does not go this way.
  if (desk && (have === 'card' ? desk.card : have !== desk.intake.split(':')[0])) {
    const pay = have === 'card' ? 'Pay by card.' : `Pay with your ${have === 'other' ? 'coin' : ticker}.`;
    out.push({ via: 'desk', pay: have === 'card' ? 'card' : 'coin', title: `Buy from the ${desk.name} treasury`, steps: ['Make a burner wallet in one tap and copy its BSTY address.', `${pay} The payment runs through SimpleSwap.`, `${desk.name} sends the BSTY to your address. You pay first and trust ${desk.name} to send.`] });
  }
  const start = have === 'card' ? (on.fiat ? 'Pay by card through SimpleSwap' : null) : on.simpleswap ? (have === 'other' ? 'Swap your coin at SimpleSwap' : `Swap your ${ticker} at SimpleSwap`) : null;
  if (on.board && !direct && start) {
    out.push({ via: 'simpleswap', swapTo: 'ltc:ltc', title: 'Through Litecoin, then person to person', steps: [`${start} for LTC, sent to your burner's Litecoin address.`, 'Swap that LTC for BSTY with an offer from the board.', 'Only the first step trusts a third party.'] });
  }
  if (on.biconomy) {
    const toUsdt = have === 'usdt' ? 'Send your USDT to your Biconomy deposit address.' : start ? `${start} for USDT, sent to your Biconomy deposit address.` : 'Get USDT into your Biconomy account.';
    const swapFirst = have !== 'usdt' && !!start;
    out.push({ via: swapFirst ? 'simpleswap' : 'biconomy', ...(swapFirst ? { swapTo: 'usdt:eth' } : {}), optional: true, title: 'Through an exchange (optional)', steps: [toUsdt, 'Buy BSTY with it on the BSTY/USDT market. This needs an account at the exchange.', 'Withdraw the BSTY to your own gb1 address.'] });
  }
  return out;
}
