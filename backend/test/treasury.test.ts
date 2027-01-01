/**
 * The treasury desk's arithmetic and settings. What matters most: what is owed
 * is worked out in whole numbers and rounded down, and the desk is off unless
 * every part of it is set.
 */
import { describe, it, expect } from 'vitest';
import { DeskError, afterExchange, bstyText, compareDecimal, deskInfo, deskSettings, owedBoosts, parseDecimal, parseNote, withinLimits, type DeskConfig } from '../src/lib/treasury.js';

const TOKEN = 'desk-token-for-tests-0123456789';
const FULL: DeskConfig = { enabled: true, open: true, card: true, name: 'GlobalBoost', intake: 'ltc:ltc', address: 'ltc1qtreasuryaddressxxxxxxxxxxxxxxxxxxxxxx', extraId: '', rate: '2500', min: '0.05', max: '5', hours: 24, contact: 'desk@example.com', adminToken: TOKEN };

describe('treasury desk: amounts', () => {
  it('reads decimals and nothing else', () => {
    expect(parseDecimal('12.5')).toEqual({ units: 125n, scale: 1 });
    expect(parseDecimal(' 0.00000001 ')).toEqual({ units: 1n, scale: 8 });
    expect(parseDecimal('7')).toEqual({ units: 7n, scale: 0 });
    for (const bad of ['', '-1', '1e5', '1,5', '.5', '5.', 'abc', null, undefined, 7, '1.2.3']) expect(parseDecimal(bad)).toBeNull();
  });

  it('compares decimals of different lengths', () => {
    expect(compareDecimal('0.5', '0.50')).toBe(0);
    expect(compareDecimal('0.049', '0.05')).toBe(-1);
    expect(compareDecimal('5.0001', '5')).toBe(1);
    expect(compareDecimal('x', '5')).toBeNull();
  });

  it('works out what is owed in boosts, exactly, rounding down', () => {
    // 1.2 LTC at 2500 BSTY each is 3000 BSTY.
    expect(owedBoosts('1.2', '2500')).toBe(300_000_000_000n);
    // No floating point: 0.1 + 0.2 style sums do not creep in.
    expect(owedBoosts('0.1', '0.3')).toBe(3_000_000n);
    expect(owedBoosts('0.12345678', '1234.5678')).toBe(15_241_576_527n);
    // A third of a boost is nothing; the desk never owes a part of one.
    expect(owedBoosts('0.00000001', '0.33')).toBe(0n);
    expect(owedBoosts('3', '0.33333333')).toBe(99_999_999n);
    // Nothing arrived, or nothing readable: nothing is owed and nothing is guessed.
    for (const none of [null, '', '0', '0.000', 'about 1']) expect(owedBoosts(none, '2500')).toBeNull();
    expect(owedBoosts('1', '0')).toBeNull();
  });

  it('writes boosts as BSTY', () => {
    expect(bstyText(300_000_000_000n)).toBe('3000');
    expect(bstyText(150_000_000n)).toBe('1.5');
    expect(bstyText(1n)).toBe('0.00000001');
    expect(bstyText(0n)).toBe('0');
  });

  it('checks an order against the smallest and largest the desk takes', () => {
    const desk = deskSettings(FULL, true).desk!;
    expect(withinLimits(desk, '0.05')).toBeNull();
    expect(withinLimits(desk, '5')).toBeNull();
    expect(withinLimits(desk, '0.0499')).toMatch(/below the smallest order.*0\.05 LTC/);
    expect(withinLimits(desk, '5.01')).toMatch(/above the largest order.*5 LTC/);
    expect(withinLimits({ ...desk, min: null, max: null }, '1000000')).toBeNull();
  });
});

describe('treasury desk: settings', () => {
  it('is off unless it is switched on, and says nothing is missing then', () => {
    expect(deskSettings({ ...FULL, enabled: false }, true)).toEqual({ desk: null, missing: [] });
    expect(deskInfo(null, true)).toEqual({ enabled: false, trust: 'desk' });
  });

  it('stays off, and says what is missing, when a part is not set', () => {
    const cases: [Partial<DeskConfig>, RegExp][] = [
      [{ address: '' }, /TREASURY_INTAKE_ADDRESS/],
      [{ rate: '' }, /TREASURY_RATE/],
      [{ rate: '0' }, /TREASURY_RATE/],
      [{ rate: 'cheap' }, /TREASURY_RATE/],
      [{ adminToken: 'short' }, /TREASURY_ADMIN_TOKEN/],
      [{ intake: 'litecoin' }, /TREASURY_INTAKE /],
      [{ min: '6', max: '5' }, /TREASURY_MIN is above TREASURY_MAX/],
      [{ max: 'lots' }, /TREASURY_MAX/],
    ];
    for (const [part, names] of cases) {
      const r = deskSettings({ ...FULL, ...part }, true);
      expect(r.desk).toBeNull();
      expect(r.missing.join('; ')).toMatch(names);
    }
    // Payments reach the desk through SimpleSwap: without its key there is no desk.
    const noSwap = deskSettings(FULL, false);
    expect(noSwap.desk).toBeNull();
    expect(noSwap.missing.join('; ')).toMatch(/SIMPLESWAP_API_KEY/);
  });

  it('is on when everything is there, and tells pages only what they may know', () => {
    const { desk, missing } = deskSettings(FULL, true);
    expect(missing).toEqual([]);
    expect(desk).toMatchObject({ name: 'GlobalBoost', intake: { ticker: 'ltc', network: 'ltc' }, rate: '2500', min: '0.05', max: '5', hours: 24, extraId: null });
    const info = deskInfo(desk, false);
    expect(info).toEqual({ enabled: true, trust: 'desk', name: 'GlobalBoost', open: true, intake: 'ltc:ltc', rate: '2500', min: '0.05', max: '5', hours: 24, contact: 'desk@example.com', card: false });
    // Cards need both: the operator's yes and SimpleSwap's fiat key. Closing the desk is said as it is.
    expect(deskInfo(desk, true).card).toBe(true);
    expect(deskInfo(deskSettings({ ...FULL, card: false }, true).desk, true).card).toBe(false);
    expect(deskInfo(deskSettings({ ...FULL, open: false }, true).desk, true)).toMatchObject({ enabled: true, open: false });
    // The token never leaves; the intake address is shown on the desk page only, to the operator.
    expect(JSON.stringify(info)).not.toContain(TOKEN);
    expect(JSON.stringify(info)).not.toContain(FULL.address);
  });

  it('follows the payment: waiting, on its way, arrived or failed', () => {
    expect(afterExchange('waiting')).toBe('waiting');
    for (const s of ['confirming', 'exchanging', 'sending', 'verifying', 'something new']) expect(afterExchange(s)).toBe('paying');
    expect(afterExchange('finished')).toBe('due');
    for (const s of ['failed', 'refunded', 'expired']) expect(afterExchange(s)).toBe('failed');
  });

  it('takes a one-line note from the operator', () => {
    expect(parseNote(' Refunded by hand,\nsee email ')).toBe('Refunded by hand, see email');
    expect(parseNote('')).toBeNull();
    expect(parseNote(undefined)).toBeNull();
    expect(() => parseNote(7)).toThrow(DeskError);
    expect(() => parseNote('x'.repeat(301))).toThrow(/too long/);
  });
});
