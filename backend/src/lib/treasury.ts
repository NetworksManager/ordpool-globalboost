/**
 * The treasury desk: the operator sells BSTY out of its own stock.
 *
 * A visitor says where the BSTY should go (their burner wallet's address, or
 * any address they type) and pays with a card or a coin through SimpleSwap.
 * SimpleSwap delivers one coin, the intake coin, to the operator's address.
 * Once it has arrived, the operator sends the BSTY from a wallet of its own,
 * a burner filled for the purpose, and the explorer sees that payment on the
 * chain and marks the order as sent.
 *
 * What the explorer does here is keep the order book of the desk. It holds no
 * key and sends nothing: the intake address is a receiving address, and the
 * BSTY leaves from the operator's wallet, by the operator's hand. Between the
 * payment arriving and the BSTY going out, the buyer trusts the operator. The
 * page says so. See docs/SWAP.md, "The treasury desk".
 */
import { ProviderError, parseCurrencyId, type CurrencyId } from './simpleswap.js';

export class DeskError extends Error {}

const COIN = 100_000_000n;
const DECIMAL = /^\d{1,24}(\.\d{1,24})?$/;

/** A decimal that is not negative, as whole digits and a number of decimal places: "12.5" is 125 and 1. */
export function parseDecimal(value: unknown): { units: bigint; scale: number } | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!DECIMAL.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return { units: BigInt(whole + fraction), scale: fraction.length };
}

/** -1, 0 or 1 for two decimals, or null when one of them is not a decimal. */
export function compareDecimal(a: string, b: string): number | null {
  const x = parseDecimal(a);
  const y = parseDecimal(b);
  if (!x || !y) return null;
  const scale = Math.max(x.scale, y.scale);
  const left = x.units * 10n ** BigInt(scale - x.scale);
  const right = y.units * 10n ** BigInt(scale - y.scale);
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * What the desk owes, in boosts: the intake coin that arrived, times the rate
 * (BSTY for one intake coin), rounded down. Whole-number arithmetic throughout.
 */
export function owedBoosts(received: string | null, rate: string): bigint | null {
  const amount = parseDecimal(received);
  const price = parseDecimal(rate);
  if (!amount || !price || amount.units === 0n || price.units === 0n) return null;
  return (amount.units * price.units * COIN) / 10n ** BigInt(amount.scale + price.scale);
}

/** Boosts as BSTY, without trailing zeros: 150000000 is "1.5". */
export function bstyText(boosts: bigint): string {
  const whole = boosts / COIN;
  const rest = (boosts % COIN).toString().padStart(8, '0').replace(/0+$/, '');
  return rest ? `${whole}.${rest}` : `${whole}`;
}

export interface DeskConfig {
  enabled: boolean;
  /** False: no new orders. Orders already made, and the desk page, go on. */
  open: boolean;
  /** False: coins only, no card or bank payments at the desk. */
  card: boolean;
  name: string;
  intake: string;
  address: string;
  extraId: string;
  rate: string;
  min: string;
  max: string;
  hours: number;
  contact: string;
  adminToken: string;
}

export interface DeskSettings {
  /** Takes new orders. Closing it leaves the orders already made where they are. */
  open: boolean;
  /** Takes card and bank payments, if SimpleSwap is set up for them. */
  card: boolean;
  /** Who runs the desk, as the page names them. */
  name: string;
  /** The one coin the desk takes, as SimpleSwap names it. */
  intake: CurrencyId;
  /** The operator's receiving address for that coin. Not a secret. */
  address: string;
  extraId: string | null;
  /** BSTY paid for one intake coin. */
  rate: string;
  /** Smallest and largest order, in the intake coin. */
  min: string | null;
  max: string | null;
  /** How soon the operator promises to send, in hours. */
  hours: number;
  contact: string | null;
  adminToken: string;
}

const ADDRESS = /^[A-Za-z0-9:_-]{14,120}$/;
const EXTRA = /^[A-Za-z0-9:_.-]{1,80}$/;

/**
 * The desk as configured, or the reasons it stays off. It is only on when
 * every part is there: half a desk would take payments it cannot deliver on.
 */
export function deskSettings(c: DeskConfig, simpleswapOn: boolean): { desk: DeskSettings | null; missing: string[] } {
  if (!c.enabled) return { desk: null, missing: [] };
  const missing: string[] = [];
  let intake: CurrencyId | null = null;
  try {
    intake = parseCurrencyId(c.intake);
  } catch {
    missing.push('TREASURY_INTAKE (a currency as SimpleSwap names it, like ltc:ltc)');
  }
  if (!simpleswapOn) missing.push('SIMPLESWAP_API_KEY (payments reach the desk through SimpleSwap)');
  if (!ADDRESS.test(c.address.trim())) missing.push('TREASURY_INTAKE_ADDRESS (your own receiving address for the intake coin)');
  const extraId = c.extraId.trim();
  if (extraId && !EXTRA.test(extraId)) missing.push('TREASURY_INTAKE_EXTRA_ID (letters and digits only)');
  const rate = parseDecimal(c.rate);
  if (!rate || rate.units === 0n) missing.push('TREASURY_RATE (BSTY for one intake coin, like 2500)');
  const min = c.min.trim();
  const max = c.max.trim();
  if (min && !parseDecimal(min)) missing.push('TREASURY_MIN (a number, in the intake coin)');
  if (max && !parseDecimal(max)) missing.push('TREASURY_MAX (a number, in the intake coin)');
  if (min && max && compareDecimal(min, max) === 1) missing.push('TREASURY_MIN is above TREASURY_MAX');
  if (c.adminToken.trim().length < 24) missing.push('TREASURY_ADMIN_TOKEN (at least 24 characters, for the desk page)');
  if (missing.length || !intake) return { desk: null, missing };
  return {
    desk: {
      open: c.open,
      card: c.card,
      name: c.name.trim().slice(0, 60) || 'The operator',
      intake,
      address: c.address.trim(),
      extraId: extraId || null,
      rate: c.rate.trim(),
      min: min || null,
      max: max || null,
      hours: Number.isFinite(c.hours) && c.hours > 0 ? Math.min(Math.round(c.hours), 24 * 14) : 24,
      contact: c.contact.trim().slice(0, 200) || null,
      adminToken: c.adminToken.trim(),
    },
    missing: [],
  };
}

/** What the pages may know about the desk. No token, and the address only because it is a public one. */
export function deskInfo(desk: DeskSettings | null, card: boolean) {
  if (!desk) return { enabled: false as const, trust: 'desk' as const };
  return {
    enabled: true as const,
    trust: 'desk' as const,
    name: desk.name,
    /** False: closed for new orders for now. */
    open: desk.open,
    intake: `${desk.intake.ticker}:${desk.intake.network}`,
    /** BSTY for one intake coin. */
    rate: desk.rate,
    min: desk.min,
    max: desk.max,
    hours: desk.hours,
    contact: desk.contact,
    /** Card and bank payments: the operator allows them, and SimpleSwap's fiat (or all types) key is set. */
    card: card && desk.card,
  };
}

export type OrderStatus = 'waiting' | 'paying' | 'due' | 'sent' | 'failed' | 'cancelled';
export const OPEN_STATUSES: OrderStatus[] = ['waiting', 'paying', 'due'];

/** Where an order stands, going by the exchange that carries its payment. */
export function afterExchange(exchangeStatus: string): 'waiting' | 'paying' | 'due' | 'failed' {
  if (exchangeStatus === 'finished') return 'due';
  if (exchangeStatus === 'failed' || exchangeStatus === 'refunded' || exchangeStatus === 'expired') return 'failed';
  return exchangeStatus === 'waiting' ? 'waiting' : 'paying';
}

/** Is an amount of the intake coin inside what the desk takes? Says why not, in words. */
export function withinLimits(desk: Pick<DeskSettings, 'min' | 'max' | 'intake'>, intakeAmount: string): string | null {
  const coin = desk.intake.ticker.toUpperCase();
  if (!parseDecimal(intakeAmount)) return 'That amount cannot be read.';
  if (desk.min && compareDecimal(intakeAmount, desk.min) === -1) return `That is below the smallest order the desk takes (${desk.min} ${coin}).`;
  if (desk.max && compareDecimal(intakeAmount, desk.max) === 1) return `That is above the largest order the desk takes (${desk.max} ${coin}).`;
  return null;
}

/** A note the operator leaves on an order: one line of plain text. */
export function parseNote(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new DeskError('The note has to be text.');
  const text = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (text.length > 300) throw new DeskError('The note is too long (300 characters at most).');
  return text || null;
}

export { ProviderError };
