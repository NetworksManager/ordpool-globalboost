/**
 * Links into GlobalBoost Burner, the browser wallet (burner.globalboost.ai,
 * github.com/NetworksManager/globalboost-burner-wallet).
 *
 * The burner is a page of its own: a key is made in the browser on the first
 * visit and never leaves it. It refuses to run inside another page's frame, so
 * the explorer hands people over with a link that opens in a new tab. The part
 * after "#" names the screen and carries what the explorer already knows (which
 * listing, which inscription, which address and amount). It stays in the
 * browser and is never sent to a server.
 *
 * Every route here exists in the burner today (src/App.tsx and src/core/uri.ts
 * there). docs/BURNER.md lists them, and what the burner does not take by link
 * yet.
 */

export const DEFAULT_BURNER_URL = 'https://burner.globalboost.ai/';

/** Chains the burner's payment links understand ("c" in #/pay). */
export type PayChain = 'bsty' | 'btc';
/** Networks the burner can send from, each with a page of its own there (#/assets/<net>) that shows the address. */
export type BurnerNet = 'bsty' | 'btc' | 'ltc' | 'doge' | 'eth' | 'bsc' | 'avax' | 'hyper' | 'hedera';

/**
 * The burner network a swap service's network name stands for, or null when
 * the burner cannot send from that network (so nothing should be sent there
 * that is meant to be moved on).
 */
export function burnerNetOf(network: string): BurnerNet | null {
  const map: Record<string, BurnerNet> = { btc: 'btc', ltc: 'ltc', doge: 'doge', eth: 'eth', bsc: 'bsc' };
  return map[network.toLowerCase()] ?? null;
}

/**
 * Where the burner is served from, with a slash at the end. Only https (or a
 * wallet on this computer) is accepted; anything else falls back to the
 * official address, so a broken setting can never send people to a strange page.
 */
export function burnerBase(url?: string | null): string {
  try {
    const u = new URL((url ?? '').trim());
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return DEFAULT_BURNER_URL;
    return (u.origin + u.pathname).replace(/\/?$/, '/');
  } catch {
    return DEFAULT_BURNER_URL;
  }
}

const INSCRIPTION_ID = /^[0-9a-f]{64}i\d{1,10}$/;
const WIRE = /^[A-Za-z0-9_-]{1,4000}$/;
const ADDRESS = /^[A-Za-z0-9]{14,100}$/;

/** Boosts (or sats) as the plain decimal the burner reads: 150000000 is "1.5". */
export function coinText(units: number): string {
  if (!Number.isSafeInteger(units) || units <= 0) throw new Error('An amount has to be a whole number of boosts above zero.');
  const whole = Math.floor(units / 1e8);
  const frac = String(units % 1e8).padStart(8, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : String(whole);
}

export interface PayLink {
  chain?: PayChain;
  to: string;
  /** In the smallest unit: boosts for BSTY, sats for BTC. */
  amount?: number;
  memo?: string;
}

/** Every deep link the explorer uses, for a burner served from `url`. */
export function burnerLinks(url?: string | null) {
  const base = burnerBase(url);
  const at = (route: string) => `${base}#${route}`;
  return {
    base,
    /** The wallet itself. On a first visit this lights a new burner: nothing to fill in. */
    home: at('/'),
    /** Create an inscription from a photo or a few words. */
    mint: at('/mint'),
    /** The burner's own view of this explorer's market. */
    market: at('/market'),
    /** One listing, ready to buy. The id is the explorer's listing id. */
    listing(id: number): string {
      if (!Number.isSafeInteger(id) || id < 0) throw new Error('Not a listing id.');
      return at(`/market/${id}`);
    },
    /** The burner's GlobalBoost Ordinals. */
    ordinals: at('/ordinals'),
    /** One inscription. If the burner holds it, this is where Sell and Send are. */
    inscription(id: string): string {
      const clean = id.trim().toLowerCase();
      if (!INSCRIPTION_ID.test(clean)) throw new Error('Not an inscription id.');
      return at(`/ordinals/bsty/${clean}`);
    },
    /** The burner's address, as text and QR. */
    receive: (chain: PayChain = 'bsty') => at(`/receive?c=${chain}`),
    /** Add funds from another wallet. */
    fund: at('/fund'),
    /** Every network the burner has an address on. */
    allAssets: at('/assets'),
    /** One network's page: balance and address on Litecoin, Dogecoin and the others. */
    assets: (net: BurnerNet) => at(`/assets/${net}`),
    /** The Send screen with the address (and amount, and note) filled in. Nothing is sent until the person holds the button. */
    pay(p: PayLink): string {
      if (!ADDRESS.test(p.to)) throw new Error('Not an address.');
      const q = new URLSearchParams({ c: p.chain ?? 'bsty', to: p.to });
      if (p.amount !== undefined) q.set('a', coinText(p.amount));
      if (p.memo) q.set('m', p.memo.slice(0, 200));
      return at(`/pay?${q.toString()}`);
    },
    /** Swaps: offers made and taken, and "Make an offer". */
    swaps: at('/swap'),
    newSwap: at('/swap/new'),
    /** Somebody's swap offer, ready to take. `offer` is the text that starts with "o". */
    swapOffer(offer: string): string {
      if (offer[0] !== 'o' || !WIRE.test(offer)) throw new Error('Not a swap offer.');
      return at(`/swap/o/${offer}`);
    },
    /** A taker's answer, for the maker to open. `answer` is the text that starts with "t". */
    swapAnswer(answer: string): string {
      if (answer[0] !== 't' || !WIRE.test(answer)) throw new Error('Not an answer to a swap offer.');
      return at(`/swap/t/${answer}`);
    },
    settings: at('/settings'),
    backup: at('/backup'),
  };
}

export type BurnerLinks = ReturnType<typeof burnerLinks>;

/**
 * For links made from what a server said (an address, an id): the link, or null
 * when the value is not what it should be. A page then leaves the button out
 * instead of failing.
 */
export function linkOrNull(make: () => string): string | null {
  try {
    return make();
  } catch {
    return null;
  }
}
