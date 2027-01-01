/**
 * Atomic swap offers from GlobalBoost Burner, as the explorer's notice board
 * reads them.
 *
 * The burner swaps coins between two people with hash-timelocks
 * (globalboost-burner-wallet, src/core/swap). A maker publishes an offer, a
 * taker answers with terms, and from then on both wallets read everything from
 * the two chains. Offer and answer are plain text: "o" or "t" followed by
 * base64url of a JSON with its keys in a fixed order and big numbers written
 * as {"$n": "123"} (terms.ts, encodeOffer and encodeTerms).
 *
 * The board only needs to know what an offer says, that it is one the burner
 * will accept, and that an answer belongs to its offer. It holds no key and no
 * coin, and it cannot tell whether a maker has the coins: the burner checks
 * every lock on its chain before the other side locks anything.
 *
 * The board lists coin for coin offers between GlobalBoost and Bitcoin,
 * Litecoin or Dogecoin, which is the way to get BSTY (or sell it) without an
 * exchange. Other offers are still good between two people, as a link.
 */
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { base64urlnopad, hex, utf8 } from '@scure/base';

/** A message that can be shown to the person who pasted the offer. */
export class BoardError extends Error {}

export const BOARD_NETS = {
  bsty: { name: 'GlobalBoost', ticker: 'BSTY' },
  btc: { name: 'Bitcoin', ticker: 'BTC' },
  ltc: { name: 'Litecoin', ticker: 'LTC' },
  doge: { name: 'Dogecoin', ticker: 'DOGE' },
} as const;
export type BoardNet = keyof typeof BOARD_NETS;
export const isBoardNet = (v: unknown): v is BoardNet => typeof v === 'string' && Object.hasOwn(BOARD_NETS, v);

/** The burner's own limits (terms.ts, POLICY). An offer outside them is refused there, so it is refused here. */
export const POLICY = {
  minGap: 6 * 3600,
  minTakerWindow: 3 * 3600,
  maxTotal: 7 * 86400,
};

/** The longest text the burner reads (terms.ts, MAX_WIRE). */
export const MAX_WIRE = 4_000;

/** An amount of a network's own coin, in its smallest unit (boosts, sats, litoshis, koinu). */
export interface BoardCoin {
  net: BoardNet;
  amount: number;
}

export interface BoardOffer {
  /** SHA-256 of the maker's secret. It names the swap. */
  hash: string;
  /** What the maker locks, and the taker gets. */
  give: BoardCoin;
  /** What the maker asks for, and the taker locks. */
  want: BoardCoin;
  /** Unix seconds. The burner does not accept the offer after this. */
  expires: number;
  /** Seconds the taker's lock runs from the moment of accepting. */
  takerWindow: number;
  /** Seconds between the taker's refund time and the maker's. */
  gap: number;
  /** The text exactly as the burner wrote it. */
  payload: string;
}

export interface BoardAnswer {
  hash: string;
  /** Unix seconds from which the taker can take their lock back. */
  takerRefund: number;
  makerRefund: number;
  payload: string;
}

const HEX64 = /^[0-9a-f]{64}$/;
const WIRE = /^[ot][A-Za-z0-9_-]+$/;

/** JSON with keys in a fixed order and big numbers as {"$n": "..."}: the burner's canonical form. */
function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) => {
    if (typeof x === 'bigint') return { $n: x.toString() };
    if (x && typeof x === 'object' && !Array.isArray(x)) return Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)));
    return x;
  });
}

function revive(text: string): unknown {
  return JSON.parse(text, (_k, x: unknown) => {
    if (x && typeof x === 'object' && '$n' in (x as object)) {
      const n = (x as { $n: unknown }).$n;
      if (typeof n !== 'string' || !/^\d{1,78}$/.test(n)) throw new Error('bad number');
      return BigInt(n);
    }
    return x;
  });
}

/**
 * The offer or answer text inside whatever somebody pasted: the bare text, or a
 * burner link (…#/swap/o/<offer>, …#/swap/t/<answer>).
 */
export function wireText(input: string, tag: 'o' | 't'): string {
  const raw = input.trim();
  const fromLink = new RegExp(`swap/${tag}/(${tag}[A-Za-z0-9_-]+)`).exec(raw)?.[1];
  const text = fromLink ?? raw;
  if (text.length > MAX_WIRE || !WIRE.test(text) || text[0] !== tag) {
    throw new BoardError(tag === 'o'
      ? 'That is not a swap offer. Paste the link GlobalBoost Burner shows under "Share the offer".'
      : 'That is not an answer to a swap offer. Paste the link GlobalBoost Burner shows under "Share the answer".');
  }
  return text;
}

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);

function decode(text: string): Raw {
  const v = revive(utf8.encode(base64urlnopad.decode(text.slice(1))));
  if (!isObject(v)) throw new Error('not an object');
  return v;
}

/** A compressed public key on secp256k1, in hex: who somebody is on a Bitcoin-style chain. */
function pubkeyOk(v: unknown): v is string {
  if (typeof v !== 'string' || !/^0[23][0-9a-f]{64}$/.test(v)) return false;
  try {
    secp256k1.Point.fromBytes(hex.decode(v));
    return true;
  } catch {
    return false;
  }
}

function coin(v: unknown, side: string): BoardCoin {
  if (!isObject(v)) throw new BoardError('That is not a swap offer.');
  if (v.kind !== 'coin' || !isBoardNet(v.net)) {
    throw new BoardError(`The board lists coin for coin swaps between GlobalBoost and Bitcoin, Litecoin or Dogecoin. What the maker ${side} here is something else. Such an offer still works between two people: send the link directly.`);
  }
  const amount = v.amount;
  if (typeof amount !== 'bigint' || amount <= 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new BoardError('An amount in the offer is missing or out of range.');
  return { net: v.net, amount: Number(amount) };
}

function party(v: unknown, who: string): { give: string; want: string } {
  if (!isObject(v) || !pubkeyOk(v.give) || !pubkeyOk(v.want)) throw new BoardError(`The ${who}'s keys are not valid.`);
  return { give: v.give, want: v.want };
}

function readOffer(raw: Raw, now: number): Omit<BoardOffer, 'payload'> & { maker: { give: string; want: string } } {
  if (raw.v !== 1) throw new BoardError('This offer was made by a newer version of the wallet than the board understands.');
  if (typeof raw.hash !== 'string' || !HEX64.test(raw.hash)) throw new BoardError('The offer has no valid hash.');
  const give = coin(raw.give, 'gives');
  const want = coin(raw.want, 'asks for');
  if ((give.net === 'bsty') === (want.net === 'bsty')) throw new BoardError('The board is for getting or selling BSTY: exactly one side of the offer has to be GlobalBoost.');
  const maker = party(raw.maker, 'maker');
  if (!isObject(raw.contracts)) throw new BoardError('That is not a swap offer.');
  const { takerWindow, gap, expires } = raw;
  if (!Number.isSafeInteger(takerWindow) || !Number.isSafeInteger(gap)) throw new BoardError('The offer has no valid times.');
  if ((takerWindow as number) < POLICY.minTakerWindow + 3600) throw new BoardError('The offer leaves the taker too little time.');
  if ((gap as number) < POLICY.minGap) throw new BoardError('The refund times of the offer are too close together to be safe.');
  if ((takerWindow as number) + (gap as number) > POLICY.maxTotal) throw new BoardError('The offer would lock coins for too long.');
  if (!Number.isSafeInteger(expires) || (expires as number) <= now) throw new BoardError('This offer has expired. Make a new one in GlobalBoost Burner.');
  return { hash: raw.hash, give, want, maker, takerWindow: takerWindow as number, gap: gap as number, expires: expires as number };
}

/** Reads an offer somebody pasted (text or link). Throws a BoardError that says what is wrong. */
export function decodeOffer(input: string, now: number): BoardOffer {
  const payload = wireText(input, 'o');
  let raw: Raw;
  try {
    raw = decode(payload);
  } catch {
    throw new BoardError('That is not a swap offer.');
  }
  const { maker: _maker, ...offer } = readOffer(raw, now);
  return { ...offer, payload };
}

/**
 * Reads a taker's answer to `offer` (text or link) and checks that it is that
 * offer, completed by a taker, with nothing else changed: the check the
 * maker's burner makes before it locks (terms.ts, termsMatchOffer).
 */
export function decodeAnswer(input: string, offer: BoardOffer, now: number): BoardAnswer {
  const payload = wireText(input, 't');
  let raw: Raw;
  let offered: Raw;
  try {
    raw = decode(payload);
    offered = decode(offer.payload);
  } catch {
    throw new BoardError('That is not an answer to a swap offer.');
  }
  const { taker, takerRefund, makerRefund, ...rest } = raw;
  const { expires: _expires, ...terms } = offered;
  if (canonical(rest) !== canonical(terms)) throw new BoardError('This answer belongs to another offer, or changes something in this one.');
  const t = party(taker, 'taker');
  const maker = party(offered.maker, 'maker');
  if (!Number.isSafeInteger(takerRefund) || !Number.isSafeInteger(makerRefund)) throw new BoardError('The refund times of the answer are not valid.');
  if ((makerRefund as number) - (takerRefund as number) !== offer.gap) throw new BoardError('The refund times of the answer do not match the offer.');
  if ((takerRefund as number) > now + offer.takerWindow + 900) throw new BoardError('The refund times of the answer lie further ahead than the offer allows.');
  if ((makerRefund as number) > 0xffffffff) throw new BoardError('The refund times of the answer are out of range.');
  // The maker's burner does not start a swap with less than this left (engine.ts, makerStep).
  if (now + POLICY.minTakerWindow >= (takerRefund as number)) throw new BoardError('This answer is too old to start the swap. Take the offer again in GlobalBoost Burner.');
  if (t.give === maker.give || t.want === maker.want) throw new BoardError('Both sides of this answer are the same wallet.');
  return { hash: offer.hash, takerRefund: takerRefund as number, makerRefund: makerRefund as number, payload };
}

/** How much of `want` one whole coin of `give` costs, for sorting and for showing a rate. */
export function rate(o: Pick<BoardOffer, 'give' | 'want'>): number {
  return o.want.amount / o.give.amount;
}
