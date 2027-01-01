/**
 * The treasury desk as the pages see it: the operator sells BSTY out of its
 * own stock to people who pay with a card or a coin through SimpleSwap. The
 * buyer pays first and trusts the operator to send. See docs/SWAP.md.
 */

/** What GET /api/v1/site says about the desk. */
export type DeskInfo =
  | { enabled: false; trust: 'desk' }
  | {
      enabled: true;
      trust: 'desk';
      /** Who runs it. */
      name: string;
      /** False: closed for new orders for now. Orders already made go on. */
      open: boolean;
      /** The coin it is paid in, as "ticker:network". */
      intake: string;
      /** BSTY for one intake coin. */
      rate: string;
      min: string | null;
      max: string | null;
      /** How soon the operator promises to send, in hours. */
      hours: number;
      contact: string | null;
      /** Card and bank payments are set up. */
      card: boolean;
    };

export interface DeskQuote {
  from: string;
  amount: string;
  intake: { currency: string; amount: string | null };
  rate: string;
  /** Boosts. */
  bsty: number | null;
  min: string | null;
  max: string | null;
  problem: string | null;
}

export type OrderStatus = 'waiting' | 'paying' | 'due' | 'sent' | 'failed' | 'cancelled';

export interface DeskOrder {
  id: string;
  status: OrderStatus | string;
  createdAt: string;
  updatedAt: string;
  pay: { from: string; amount: string; exchangeId: string; exchangeStatus: string; depositAddress: string | null; depositExtraId: string | null; redirectUrl: string | null };
  intake: { currency: string; expected: string | null; received: string | null };
  rate: string;
  /** Boosts owed, once the payment has arrived. */
  owed: number | null;
  /** Boosts it would be, before that. */
  estimate: number | null;
  address: string;
  payout: { txid: string; vout: number; at: string | null } | null;
  note: string | null;
  desk: { name: string; hours: number; contact: string | null } | null;
}

export const ORDER_STEPS = ['Payment', 'On its way', 'At the desk', 'BSTY sent'];

/** Where an order stands, in words, with the step of ORDER_STEPS it is on. */
export function orderInfo(status: string): { text: string; tone: '' | 'green' | 'amber' | 'red' | 'navy'; step: number; done: boolean } {
  switch (status) {
    case 'waiting': return { text: 'Waiting for your payment', tone: 'amber', step: 0, done: false };
    case 'paying': return { text: 'Payment on its way', tone: 'navy', step: 1, done: false };
    case 'due': return { text: 'Payment arrived: BSTY to be sent', tone: 'navy', step: 2, done: false };
    case 'sent': return { text: 'BSTY sent', tone: 'green', step: 4, done: true };
    case 'failed': return { text: 'Payment did not complete', tone: 'red', step: 0, done: true };
    case 'cancelled': return { text: 'Cancelled by the desk', tone: 'red', step: 0, done: true };
    default: return { text: status, tone: '', step: 0, done: false };
  }
}

/** Orders that will not change any more. */
export const orderIsFinal = (status: string) => status === 'sent' || status === 'failed' || status === 'cancelled';

/** "ltc:ltc" as "LTC", "usdt:trx" as "USDT (TRX)". */
export function coinName(id: string): string {
  const [ticker = '', network = ''] = id.split(':');
  return ticker === network || !network ? ticker.toUpperCase() : `${ticker.toUpperCase()} (${network.toUpperCase()})`;
}

/** An email address or an https link, as something to click. Anything else is shown as text only. */
export function contactHref(contact: string | null | undefined): string | null {
  const c = (contact ?? '').trim();
  if (/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(c)) return `mailto:${c}`;
  try {
    const u = new URL(c);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** A GlobalBoost address by its looks. The server asks the node; this only catches slips before a payment is started. */
export function looksLikeBstyAddress(text: string): boolean {
  const a = text.trim();
  return /^gb1[02-9ac-hj-np-z]{20,90}$/.test(a) || /^[1-9A-HJ-NP-Za-km-z]{26,36}$/.test(a);
}

/* ---- orders made in this browser. The id is the only way back to an order, so it is kept here. ---- */

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const ORDERS_KEY = 'ordpool.desk.orders';
const ORDER_ID = /^[A-Za-z0-9_-]{16,32}$/;

function storage(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function savedOrders(store: Store | null = storage()): string[] {
  try {
    const v: unknown = JSON.parse(store?.getItem(ORDERS_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && ORDER_ID.test(x)).slice(0, 20) : [];
  } catch {
    return [];
  }
}

function write(ids: string[], store: Store | null): string[] {
  try {
    store?.setItem(ORDERS_KEY, JSON.stringify(ids));
  } catch {
    /* private mode: the order is still on the page, just not after a reload */
  }
  return ids;
}

export const saveOrder = (id: string, store: Store | null = storage()) => (ORDER_ID.test(id) ? write([id, ...savedOrders(store).filter((x) => x !== id)].slice(0, 20), store) : savedOrders(store));
export const forgetOrder = (id: string, store: Store | null = storage()) => write(savedOrders(store).filter((x) => x !== id), store);
