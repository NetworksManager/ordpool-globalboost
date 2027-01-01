/**
 * The swap board reads what GlobalBoost Burner writes. The offers and answers
 * here were made by the burner's own code (see the fixture), so these tests
 * fail if the two ever stop agreeing on the text.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { base64urlnopad, utf8 } from '@scure/base';
import { BoardError, MAX_WIRE, decodeAnswer, decodeOffer, rate, wireText } from '../src/lib/swapboard.js';

const v = JSON.parse(readFileSync(new URL('./fixtures/burner-swap-vectors.json', import.meta.url), 'utf8'));
const now: number = v.now;
const problem = (fn: () => unknown): string => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(BoardError);
    return (err as Error).message;
  }
  throw new Error('expected a BoardError');
};
/** The burner's encoding, to make broken variants of a real offer. */
const recode = (text: string, change: (o: any) => void): string => {
  const o = JSON.parse(utf8.encode(base64urlnopad.decode(text.slice(1))));
  change(o);
  return text[0] + base64urlnopad.encode(utf8.decode(JSON.stringify(o)));
};

describe('swap board: offers made by GlobalBoost Burner', () => {
  it('reads an offer that sells BSTY for BTC', () => {
    const o = decodeOffer(v.bstyForBtc.offer, now);
    expect(o).toMatchObject({
      hash: 'a1'.repeat(32),
      give: { net: 'bsty', amount: 500_00000000 },
      want: { net: 'btc', amount: 25_000 },
      takerWindow: 12 * 3600,
      gap: 12 * 3600,
      expires: now + 7 * 86400,
    });
    // Stored and handed out exactly as the burner wrote it.
    expect(o.payload).toBe(v.bstyForBtc.offer);
    expect(rate(o)).toBeCloseTo(25_000 / 500_00000000, 12);
  });

  it('reads offers in both directions and with Litecoin and Dogecoin', () => {
    expect(decodeOffer(v.ltcForBsty.offer, now)).toMatchObject({ give: { net: 'ltc', amount: 1_00000000 }, want: { net: 'bsty', amount: 2000_00000000 } });
    expect(decodeOffer(v.bstyForDoge.offer, now)).toMatchObject({ give: { net: 'bsty' }, want: { net: 'doge', amount: 40_00000000 } });
  });

  it('takes the link the burner shares as well as the bare text', () => {
    const link = `https://burner.globalboost.ai/#/swap/o/${v.bstyForBtc.offer}`;
    expect(decodeOffer(`  ${link}\n`, now).payload).toBe(v.bstyForBtc.offer);
    expect(wireText(link, 'o')).toBe(v.bstyForBtc.offer);
  });

  it('agrees with the burner about an expired offer', () => {
    expect(v.expired.problem).toMatch(/expired/);
    expect(problem(() => decodeOffer(v.expired.offer, now))).toMatch(/expired/);
    // The same offer a week later.
    expect(problem(() => decodeOffer(v.bstyForBtc.offer, now + 8 * 86400))).toMatch(/expired/);
  });

  it('lists only coin for coin swaps with BSTY on exactly one side', () => {
    // Each of these is a good offer in the burner. The board is just not the place for it.
    expect(v.btcForLtc.problem).toBeNull();
    expect(problem(() => decodeOffer(v.btcForLtc.offer, now))).toMatch(/exactly one side/);
    expect(problem(() => decodeOffer(v.bstyForEth.offer, now))).toMatch(/coin for coin/);
    expect(problem(() => decodeOffer(v.inscriptionForBtc.offer, now))).toMatch(/coin for coin/);
    expect(problem(() => decodeOffer(recode(v.bstyForBtc.offer, (o) => { o.want.net = 'bsty'; }), now))).toMatch(/exactly one side/);
  });

  it('refuses what the burner would refuse', () => {
    const bad = (change: (o: any) => void) => problem(() => decodeOffer(recode(v.bstyForBtc.offer, change), now));
    expect(bad((o) => { o.v = 2; })).toMatch(/newer version/);
    expect(bad((o) => { o.hash = 'zz'; })).toMatch(/hash/);
    expect(bad((o) => { o.give.amount = { $n: '0' }; })).toMatch(/amount/);
    expect(bad((o) => { o.give.amount = 5; })).toMatch(/amount/);
    expect(bad((o) => { o.give.amount = { $n: '9007199254740993' }; })).toMatch(/amount/);
    expect(bad((o) => { o.maker.give = '02' + '00'.repeat(32); })).toMatch(/keys/);
    expect(bad((o) => { o.maker.want = 'nonsense'; })).toMatch(/keys/);
    expect(bad((o) => { o.takerWindow = 3600; })).toMatch(/too little time/);
    expect(bad((o) => { o.gap = 3600; })).toMatch(/too close/);
    expect(bad((o) => { o.takerWindow = 6 * 86400; o.gap = 2 * 86400; })).toMatch(/too long/);
    expect(bad((o) => { o.expires = 'soon'; })).toMatch(/expired/);
    expect(bad((o) => { delete o.contracts; })).toMatch(/not a swap offer/);
  });

  it('refuses text that is not an offer at all', () => {
    for (const junk of ['', 'hello', 'o', 'o!!!', `o${'A'.repeat(MAX_WIRE)}`, v.answer, 'oAAAA', `o${base64urlnopad.encode(utf8.decode('[1,2]'))}`, `o${base64urlnopad.encode(utf8.decode('{"$n":"x"}'))}`]) {
      expect(problem(() => decodeOffer(junk, now))).toMatch(/not a swap offer/);
    }
  });
});

describe('swap board: answers', () => {
  const offer = decodeOffer(v.bstyForBtc.offer, now);
  const later = now + 60;

  it('accepts the answer the burner makes when the offer is taken', () => {
    const a = decodeAnswer(v.answer, offer, later);
    expect(a.hash).toBe(offer.hash);
    expect(a.takerRefund).toBe(later + offer.takerWindow);
    expect(a.makerRefund - a.takerRefund).toBe(offer.gap);
    expect(a.payload).toBe(v.answer);
    expect(decodeAnswer(`https://burner.globalboost.ai/#/swap/t/${v.answer}`, offer, later).payload).toBe(v.answer);
  });

  it('refuses an answer to another offer, or one that changes the deal', () => {
    expect(problem(() => decodeAnswer(v.answerOther, offer, later))).toMatch(/another offer/);
    // Same offer, but the taker would lock 20,000 sats instead of 25,000.
    expect(problem(() => decodeAnswer(v.answerChanged, offer, later))).toMatch(/another offer, or changes/);
    expect(problem(() => decodeAnswer(v.bstyForBtc.offer, offer, later))).toMatch(/not an answer/);
  });

  it('refuses refund times the maker\'s burner would refuse', () => {
    const bad = (change: (t: any) => void, at = later) => problem(() => decodeAnswer(recode(v.answer, change), offer, at));
    expect(bad((t) => { t.makerRefund += 1; })).toMatch(/do not match the offer/);
    expect(bad((t) => { t.takerRefund += 86400; t.makerRefund += 86400; })).toMatch(/further ahead/);
    expect(bad((t) => { t.taker.give = 'x'; })).toMatch(/keys/);
    expect(bad((t) => { t.taker.give = t.maker.give; })).toMatch(/same wallet/);
    // Ten hours later there is too little time left to start.
    expect(problem(() => decodeAnswer(v.answer, offer, later + 10 * 3600))).toMatch(/too old/);
  });
});
