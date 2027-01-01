/**
 * Links into GlobalBoost Burner. The routes are the burner's own (src/App.tsx
 * and src/core/uri.ts in globalboost-burner-wallet): if one of these changes,
 * a button on the explorer opens the wrong screen.
 */
import { describe, it, expect } from 'vitest';
import { DEFAULT_BURNER_URL, burnerBase, burnerLinks, burnerNetOf, coinText, linkOrNull } from '../src/lib/burner';

const ID = `${'ab'.repeat(32)}i0`;

describe('burner address', () => {
  it('takes https addresses, with or without a folder, and always ends in a slash', () => {
    expect(burnerBase('https://burner.globalboost.ai')).toBe('https://burner.globalboost.ai/');
    expect(burnerBase('https://example.org/wallet')).toBe('https://example.org/wallet/');
    expect(burnerBase('https://example.org/wallet/#/mint?x=1')).toBe('https://example.org/wallet/');
    expect(burnerBase('http://localhost:5174/')).toBe('http://localhost:5174/');
  });

  it('falls back to the official address for anything it would not link to', () => {
    for (const bad of [undefined, null, '', 'burner', 'javascript:alert(1)', 'http://example.org/', 'data:text/html,hi', 'ftp://example.org']) {
      expect(burnerBase(bad)).toBe(DEFAULT_BURNER_URL);
    }
  });
});

describe('burner links', () => {
  const b = burnerLinks('https://burner.globalboost.ai/');

  it('opens the screens by the burner\'s own routes', () => {
    expect(b.home).toBe('https://burner.globalboost.ai/#/');
    expect(b.mint).toBe('https://burner.globalboost.ai/#/mint');
    expect(b.market).toBe('https://burner.globalboost.ai/#/market');
    expect(b.ordinals).toBe('https://burner.globalboost.ai/#/ordinals');
    expect(b.swaps).toBe('https://burner.globalboost.ai/#/swap');
    expect(b.newSwap).toBe('https://burner.globalboost.ai/#/swap/new');
    expect(b.fund).toBe('https://burner.globalboost.ai/#/fund');
    expect(b.receive()).toBe('https://burner.globalboost.ai/#/receive?c=bsty');
    expect(b.receive('btc')).toBe('https://burner.globalboost.ai/#/receive?c=btc');
    expect(b.assets('ltc')).toBe('https://burner.globalboost.ai/#/assets/ltc');
    expect(b.settings).toBe('https://burner.globalboost.ai/#/settings');
  });

  it('carries the listing, the inscription, and the swap offer or answer', () => {
    expect(b.listing(42)).toBe('https://burner.globalboost.ai/#/market/42');
    expect(b.inscription(ID.toUpperCase().replace('I0', 'i0'))).toBe(`https://burner.globalboost.ai/#/ordinals/bsty/${ID}`);
    expect(b.swapOffer('oeyJhIjoxfQ')).toBe('https://burner.globalboost.ai/#/swap/o/oeyJhIjoxfQ');
    expect(b.swapAnswer('teyJhIjoxfQ')).toBe('https://burner.globalboost.ai/#/swap/t/teyJhIjoxfQ');
  });

  it('fills in the Send screen the way the burner reads it', () => {
    // #/pay?c=<chain>&to=<address>&a=<coins>&m=<note>, as buildPayLink() in the burner writes it.
    const link = b.pay({ to: 'gb1p5c5szg9z2lvtehgvx5c5mm743wnlphsd3dgtnd2hl7yte48wpeyqdx32ca', amount: 49_914, memo: 'Inscription' });
    expect(link).toBe('https://burner.globalboost.ai/#/pay?c=bsty&to=gb1p5c5szg9z2lvtehgvx5c5mm743wnlphsd3dgtnd2hl7yte48wpeyqdx32ca&a=0.00049914&m=Inscription');
    expect(b.pay({ chain: 'btc', to: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', amount: 1_000_000 })).toBe('https://burner.globalboost.ai/#/pay?c=btc&to=bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq&a=0.01');
    const q = new URLSearchParams(b.pay({ to: 'gb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxw9p2f', memo: 'a & b = c' }).split('?')[1]);
    expect(q.get('m')).toBe('a & b = c');
    expect(q.has('a')).toBe(false);
  });

  it('writes amounts as plain coins, exactly', () => {
    expect(coinText(1)).toBe('0.00000001');
    expect(coinText(150_000_000)).toBe('1.5');
    expect(coinText(2_500_000_000)).toBe('25');
    expect(coinText(2_100_000_000_000_000)).toBe('21000000');
    for (const bad of [0, -5, 1.5, NaN]) expect(() => coinText(bad)).toThrow();
  });

  it('refuses to build a link from something that is not what it should be', () => {
    expect(() => b.listing(-1)).toThrow();
    expect(() => b.listing(1.5)).toThrow();
    expect(() => b.inscription('not an id')).toThrow();
    expect(() => b.inscription(`${ID}#/settings`)).toThrow();
    expect(() => b.swapOffer('teyJ')).toThrow();
    expect(() => b.swapOffer('o/../../x')).toThrow();
    expect(() => b.swapAnswer('oeyJ')).toThrow();
    expect(() => b.pay({ to: 'gb1p…?x=1' })).toThrow();
    expect(() => b.pay({ to: 'short' })).toThrow();
    // Pages use this to leave a button out instead of failing.
    expect(linkOrNull(() => b.inscription('nope'))).toBeNull();
    expect(linkOrNull(() => b.listing(7))).toBe('https://burner.globalboost.ai/#/market/7');
  });

  it('works from a folder, as a self-hosted burner does', () => {
    expect(burnerLinks('https://example.org/wallet').listing(3)).toBe('https://example.org/wallet/#/market/3');
  });

  it('knows which networks the burner can send from', () => {
    expect(burnerNetOf('LTC')).toBe('ltc');
    expect(burnerNetOf('eth')).toBe('eth');
    // The burner only watches Tron and Solana: nothing that has to move on should be sent there.
    expect(burnerNetOf('trx')).toBeNull();
    expect(burnerNetOf('sol')).toBeNull();
  });
});
