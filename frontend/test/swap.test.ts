import { describe, it, expect } from 'vitest';
import {
  bstyPerCoin, coins, currencyLabel, fitsPattern, forgetExchange, forgetOffer, isFinal, plain, plansFor, rateText, saveExchange, saveOffer, savedExchanges,
  savedOffers, searchCurrencies, sides, spread, statusInfo, takerSummary, timeLeft, type BoardOffer, type SwapCurrency,
} from '../src/lib/swap';

const side = (net: 'bsty' | 'btc' | 'ltc' | 'doge', amount: number) => ({ net, ticker: net.toUpperCase(), name: net, amount });
const offer = (give: ReturnType<typeof side>, want: ReturnType<typeof side>): Pick<BoardOffer, 'give' | 'want'> => ({ give, want });

describe('swap board: amounts and rates', () => {
  it('shows amounts as coins without noise', () => {
    expect(coins(50_000_000_000)).toBe('500');
    expect(coins(25_000)).toBe('0.00025');
    expect(coins(123_456_789_012)).toBe('1,234.56789012');
    expect(coins(1)).toBe('0.00000001');
    expect(plain(2_000_000)).toBe('2,000,000');
    expect(plain(0.0000005)).toBe('0.0000005');
    expect(plain(2.5)).toBe('2.5');
    expect(plain(0)).toBe('0');
  });

  it('reads an offer from the side of whoever takes it', () => {
    const sells = offer(side('bsty', 500_00000000), side('btc', 25_000));
    expect(sides(sells)).toMatchObject({ makerSellsBsty: true, other: { net: 'btc' } });
    expect(takerSummary(sells)).toEqual({ pay: '0.00025 BTC', get: '500 BSTY' });
    expect(bstyPerCoin(sells)).toBe(2_000_000);
    expect(rateText(sells)).toBe('1 BTC = 2,000,000 BSTY');
    const buys = offer(side('ltc', 1_00000000), side('bsty', 2000_00000000));
    expect(sides(buys)).toMatchObject({ makerSellsBsty: false, other: { net: 'ltc' } });
    expect(takerSummary(buys)).toEqual({ pay: '2,000 BSTY', get: '1 LTC' });
    expect(rateText(buys)).toBe('1 LTC = 2,000 BSTY');
  });

  it('says how long an offer stays open', () => {
    const now = 1_000_000;
    expect(timeLeft(now + 20 * 86400, now)).toBe('20 days');
    expect(timeLeft(now + 5 * 3600 + 10, now)).toBe('5 hours');
    expect(timeLeft(now + 3600, now)).toBe('1 hour');
    expect(timeLeft(now + 90, now)).toBe('1 minute');
    expect(timeLeft(now - 1, now)).toBe('ended');
  });
});

describe('swap service: currencies and exchanges', () => {
  const c = (ticker: string, network: string, name: string): SwapCurrency => ({ ticker, network, name, isFiat: false, hasExtraId: false, extraIdName: null, precision: 8, addressRegex: null, extraIdRegex: null, warningsFrom: [], warningsTo: [] });
  const list = [c('btc', 'btc', 'Bitcoin'), c('usdt', 'eth', 'Tether'), c('usdt', 'trx', 'Tether'), c('usdc', 'eth', 'USD Coin'), c('ltc', 'ltc', 'Litecoin'), c('wbtc', 'eth', 'Wrapped Bitcoin')];

  it('names a currency with its network when the two differ', () => {
    expect(currencyLabel(list[0])).toBe('BTC');
    expect(currencyLabel(list[1])).toBe('USDT on ETH');
  });

  it('finds currencies by ticker first, then by name or network', () => {
    const ids = (q: string) => searchCurrencies(list, q).map((x) => `${x.ticker}:${x.network}`);
    expect(ids('btc')).toEqual(['btc:btc', 'wbtc:eth']);
    expect(ids('usdt')).toEqual(['usdt:eth', 'usdt:trx']);
    expect(ids('usd')).toEqual(['usdt:eth', 'usdt:trx', 'usdc:eth']);
    expect(ids('lite')).toEqual(['ltc:ltc']);
    expect(ids('usdt:trx')).toEqual(['usdt:trx']);
    expect(ids('trx')).toEqual(['usdt:trx']);
    expect(ids('nothing')).toEqual([]);
    expect(searchCurrencies(list, '', 2)).toHaveLength(2);
  });

  it('checks an address against the published pattern, and has no opinion without one', () => {
    const eth = '^0x[a-fA-F0-9]{40}$';
    expect(fitsPattern('0x52908400098527886E0F7030069857D2E4169EE7', eth)).toBe(true);
    expect(fitsPattern('0x5290', eth)).toBe(false);
    // The whole address has to match, also when the pattern forgets its anchors.
    expect(fitsPattern('xx0x52908400098527886E0F7030069857D2E4169EE7', '0x[a-fA-F0-9]{40}')).toBe(false);
    expect(fitsPattern('anything', null)).toBeNull();
    expect(fitsPattern('anything', '([')).toBeNull();
  });

  it('puts every status into words', () => {
    expect(statusInfo('waiting')).toMatchObject({ text: 'Waiting for your deposit', step: 0 });
    expect(statusInfo('sending').step).toBe(3);
    expect(statusInfo('finished')).toMatchObject({ text: 'Done', tone: 'green' });
    expect(statusInfo('something-new').text).toBe('something-new');
    expect(isFinal('finished') && isFinal('refunded') && isFinal('expired') && isFinal('failed')).toBe(true);
    expect(isFinal('exchanging')).toBe(false);
  });

  it('judges how far apart buyers and sellers are', () => {
    expect(spread({ bid: 0.018, ask: 0.02 })).toBeCloseTo(0.1, 9);
    expect(spread({ bid: null, ask: 0.02 })).toBeNull();
  });
});

describe('what this browser remembers', () => {
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), raw: m };
  };

  it('keeps offers and exchanges, newest first, without doubles', () => {
    const s = store();
    saveOffer({ id: 1, token: 'a', hash: 'h1' }, s);
    saveOffer({ id: 2, token: 'b', hash: 'h2' }, s);
    expect(saveOffer({ id: 1, token: 'a2', hash: 'h1' }, s).map((o) => o.id)).toEqual([1, 2]);
    expect(savedOffers(s)[0].token).toBe('a2');
    expect(forgetOffer(1, s).map((o) => o.id)).toEqual([2]);
    saveExchange({ id: 'abc123def', from: 'btc:btc', to: 'ltc:ltc', amount: '0.01', at: 1 }, s);
    expect(savedExchanges(s)).toHaveLength(1);
    expect(forgetExchange('abc123def', s)).toEqual([]);
  });

  it('ignores whatever else is in the storage', () => {
    const s = store();
    s.raw.set('ordpool.swap.offers', '{"not":"a list"}');
    s.raw.set('ordpool.swap.exchanges', JSON.stringify([{ id: '<script>' }, { id: 'ok_id-1', from: '', to: '', amount: '', at: 0 }, 7]));
    expect(savedOffers(s)).toEqual([]);
    expect(savedExchanges(s).map((e) => e.id)).toEqual(['ok_id-1']);
    s.raw.set('ordpool.swap.offers', 'not json');
    expect(savedOffers(s)).toEqual([]);
  });
});

describe('which way to BSTY', () => {
  const all = { board: true, simpleswap: true, fiat: true, biconomy: true };
  const desk = { name: 'GlobalBoost', intake: 'ltc:ltc', card: true };

  it('puts the person to person swap first for BTC, LTC and DOGE', () => {
    for (const have of ['btc', 'ltc', 'doge'] as const) {
      const plans = plansFor(have, all);
      expect(plans[0].via).toBe('atomic');
      expect(plans.at(-1)).toMatchObject({ via: 'simpleswap', swapTo: 'usdt:eth', title: 'Through an exchange (optional)', optional: true });
    }
  });

  it('routes other coins and cards through SimpleSwap, to LTC first', () => {
    expect(plansFor('other', all).map((p) => [p.via, p.swapTo])).toEqual([['simpleswap', 'ltc:ltc'], ['simpleswap', 'usdt:eth']]);
    expect(plansFor('card', all)[0].steps[0]).toMatch(/Pay by card through SimpleSwap for LTC/);
  });

  it('never suggests the exchange: it is last, and marked optional, even for USDT', () => {
    for (const have of ['btc', 'ltc', 'doge', 'usdt', 'other', 'card'] as const) {
      for (const on of [all, { ...all, desk }]) {
        const plans = plansFor(have, on);
        const optional = plans.filter((p) => p.optional);
        expect(optional).toHaveLength(1);
        expect(plans.at(-1)).toBe(optional[0]);
        expect(optional[0].title).toMatch(/exchange \(optional\)/);
        if (plans.length > 1) expect(plans[0].optional).toBeFalsy();
      }
    }
    expect(plansFor('usdt', all).map((p) => p.via)).toEqual(['simpleswap', 'biconomy']);
  });

  it('puts the treasury desk first for a card and for coins that cannot swap person to person', () => {
    const card = plansFor('card', { ...all, desk });
    expect(card[0]).toMatchObject({ via: 'desk', pay: 'card', title: 'Buy from the GlobalBoost treasury' });
    // It says who is trusted, in the steps themselves.
    expect(card[0].steps.at(-1)).toMatch(/You pay first and trust GlobalBoost to send/);
    expect(plansFor('other', { ...all, desk }).map((p) => p.via)).toEqual(['desk', 'simpleswap', 'simpleswap']);
    expect(plansFor('usdt', { ...all, desk })[0]).toMatchObject({ via: 'desk', pay: 'coin' });
    // BTC and DOGE can swap with nobody in between: that stays first, the desk second.
    expect(plansFor('btc', { ...all, desk }).map((p) => p.via)).toEqual(['atomic', 'desk', 'simpleswap']);
    // The coin the desk is paid in does not go through the desk, and a card only when cards are set up.
    expect(plansFor('ltc', { ...all, desk }).map((p) => p.via)).toEqual(['atomic', 'simpleswap']);
    expect(plansFor('card', { ...all, desk: { ...desk, card: false } })[0].via).not.toBe('desk');
    expect(plansFor('card', { ...all, desk: null })[0].via).toBe('simpleswap');
  });

  it('only offers what the operator has switched on', () => {
    expect(plansFor('other', { ...all, simpleswap: false }).map((p) => p.via)).toEqual(['biconomy']);
    expect(plansFor('card', { ...all, fiat: false }).map((p) => p.via)).toEqual(['biconomy']);
    expect(plansFor('btc', { board: false, simpleswap: false, fiat: false, biconomy: false })).toEqual([]);
    expect(plansFor('btc', { ...all, board: false, biconomy: false })).toEqual([]);
  });
});
