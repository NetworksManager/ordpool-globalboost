/** The treasury desk's small helpers: what an order's status means, and which orders this browser remembers. */
import { describe, it, expect } from 'vitest';
import { ORDER_STEPS, coinName, contactHref, forgetOrder, looksLikeBstyAddress, orderInfo, orderIsFinal, saveOrder, savedOrders } from '../src/lib/treasury';

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

describe('treasury desk: an order in words', () => {
  it('walks through the steps and knows when an order is over', () => {
    expect(ORDER_STEPS).toHaveLength(4);
    expect(['waiting', 'paying', 'due'].map((s) => orderInfo(s).step)).toEqual([0, 1, 2]);
    expect(orderInfo('sent')).toMatchObject({ step: 4, done: true, tone: 'green' });
    for (const s of ['failed', 'cancelled']) expect(orderInfo(s)).toMatchObject({ done: true, tone: 'red' });
    expect(['waiting', 'paying', 'due'].some(orderIsFinal)).toBe(false);
    expect(['sent', 'failed', 'cancelled'].every(orderIsFinal)).toBe(true);
    // A status this page has never heard of is shown as it is, not as an error.
    expect(orderInfo('on hold')).toMatchObject({ text: 'on hold', done: false });
  });

  it('names coins the way people do', () => {
    expect(coinName('ltc:ltc')).toBe('LTC');
    expect(coinName('usdt:trx')).toBe('USDT (TRX)');
    expect(coinName('usd:usd')).toBe('USD');
  });

  it('turns the desk contact into a link only when it is an email address or an https page', () => {
    expect(contactHref('desk@example.com')).toBe('mailto:desk@example.com');
    expect(contactHref('https://t.me/example')).toBe('https://t.me/example');
    for (const no of ['javascript:alert(1)', 'http://example.com', 'Telegram: example', '', null, 'a@b', 'x@y.z"><script>']) expect(contactHref(no)).toBeNull();
  });

  it('catches an address that cannot be a GlobalBoost one before a payment is started', () => {
    expect(looksLikeBstyAddress('gb1qw508d6qejxtdg4y5r3zarvary0c5xw7kq3n0vq')).toBe(true);
    expect(looksLikeBstyAddress(' gb1pxwww0ct9ue7e8tdnlmug5m2tamfn7q06sahstg39ys4c9f3340qq3k4h0a ')).toBe(true);
    for (const no of ['', 'gb1', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', '0x52908400098527886E0F7030069857D2E4169EE7', 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9', 'not an address']) expect(looksLikeBstyAddress(no)).toBe(false);
  });
});

describe('treasury desk: orders this browser remembers', () => {
  const A = 'AAAAAAAAAAAAAAAA';
  const B = 'BBBBBBBBBBBBBBBB';

  it('keeps ids, newest first, once each, and forgets on request', () => {
    const store = memory();
    expect(savedOrders(store)).toEqual([]);
    expect(saveOrder(A, store)).toEqual([A]);
    expect(saveOrder(B, store)).toEqual([B, A]);
    expect(saveOrder(A, store)).toEqual([A, B]);
    expect(forgetOrder(A, store)).toEqual([B]);
    expect(savedOrders(store)).toEqual([B]);
  });

  it('ignores anything that is not an order id, in a link or in what was stored', () => {
    const store = memory({ 'ordpool.desk.orders': JSON.stringify([A, '<script>', 7, 'short', B]) });
    expect(savedOrders(store)).toEqual([A, B]);
    expect(saveOrder('../../etc/passwd', store)).toEqual([A, B]);
    expect(savedOrders(memory({ 'ordpool.desk.orders': 'not json' }))).toEqual([]);
    expect(savedOrders(null)).toEqual([]);
  });
});
