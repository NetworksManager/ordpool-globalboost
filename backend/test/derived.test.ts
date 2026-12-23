import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeCbor, tryDecodeCbor } from '../src/lib/cbor.js';
import { charms, decodeMessage, messageAsm, deriveMetadata, ordCurse, teleburnAddress, type CurseInput } from '../src/lib/derived.js';

const news = JSON.parse(readFileSync(new URL('./fixtures/news-2026-12-14.json', import.meta.url), 'utf8'));

describe('CBOR metadata', () => {
  it('decodes the Dec 14 2026 "Today\'s Major Events" metadata', () => {
    const m = decodeCbor(Buffer.from(news.metadataHex, 'hex')) as Record<string, any>;
    expect(m.title).toBe("Today's Major Events");
    expect(m.date).toBe('2026-12-14');
    expect(m.timezone).toBe('UTC');
    expect(m.events).toHaveLength(6);
    expect(m.events[0]).toMatchObject({ category: 'Politics / Diplomacy', location: 'Doral / Miami, Florida, USA' });
    expect(m.events[0].title).toMatch(/G20 Summit/);
    expect(m.notes).toMatch(/^Compiled from contemporaneous reporting/);
  });

  it('turns CBOR-only values into JSON safely', () => {
    const v = decodeCbor(Buffer.from('a963626967c249400000000000000000636e6567c3493fffffffffffffffff6562797465734201020167696e74206b657963663136fb3ff8000000000000636e616ef97c0065756e646566f6695f5f70726f746f5f5fa16178016361727282f5f4', 'hex')) as Record<string, any>;
    expect(v.big).toBe('1180591620717411303424');
    expect(v.neg).toBe('-1180591620717411303424');
    expect(v.bytes).toEqual({ '@bytes': '0102' });
    expect(v['1']).toBe('int key');
    expect(v.f16).toBe(1.5);
    expect(v.nan).toBe('Infinity');
    expect(v.undef).toBeNull();
    expect(Object.getPrototypeOf(v)).toBe(Object.prototype);
    expect(Object.keys(v)).toContain('__proto__');
    expect(v.arr).toEqual([true, false]);
    expect(JSON.parse(JSON.stringify(v))).toBeTruthy();
  });

  it('reads indefinite-length maps and strings', () => {
    expect(decodeCbor(Buffer.from('bf636162637f626865636c6c6fffff', 'hex'))).toEqual({ abc: 'hello' });
  });

  it('reports bad metadata instead of throwing', () => {
    expect(tryDecodeCbor(Buffer.from('a2', 'hex')).error).toMatch(/end of data/);
    expect(tryDecodeCbor(Buffer.from('0102', 'hex')).error).toMatch(/left after/);
    expect(tryDecodeCbor(Buffer.from('5bffffffffffffffff', 'hex')).error).toMatch(/exceeds/);
    expect(tryDecodeCbor(null).value).toBeNull();
    // Deep nesting is refused, not a stack overflow.
    expect(tryDecodeCbor(Buffer.alloc(10_000, 0x81)).error).toMatch(/deeply/);
  });
});

describe('derived fields', () => {
  it('recognises the Google News RSS inscription and files its categories and locations', () => {
    const d = deriveMetadata(Buffer.from(news.metadataHex, 'hex'), news.metaprotocol, news.contentType);
    expect(d.isNews).toBe(true);
    expect(d.title).toBe("Today's Major Events");
    expect(d.date).toBe('2026-12-14');
    expect(d.categories).toEqual(expect.arrayContaining(['Politics / Diplomacy', 'Politics', 'Diplomacy', 'Disaster', 'Conflict / Middle East', 'Conflict', 'Middle East', 'Law / US']));
    expect(d.locations).toEqual(expect.arrayContaining(['Doral / Miami, Florida, USA', 'USA', 'China', 'Kuwait', 'Israel', 'Ukraine / Russia', 'Ukraine', 'Russia', 'United States']));
    // No duplicates, case-insensitively.
    expect(new Set(d.categories.map((c) => c.toLowerCase())).size).toBe(d.categories.length);
  });

  it('detects news by metaprotocol or title alone', () => {
    expect(deriveMetadata(null, "Today's Events – January 2, 2027 | GlobalBoost Ordinal", 'text/html').isNews).toBe(true);
    expect(deriveMetadata(null, 'brc-20', 'text/plain').isNews).toBe(false);
    expect(deriveMetadata(null, null, 'image/png').isNews).toBe(false);
  });

  it('reads collection-style traits', () => {
    const md = Buffer.from('a4646e616d65714c696265727479204c69676874732023376a636f6c6c656374696f6ea26666616d696c796b476c6f62616c426f6f7374646e616d656e4c696265727479204c69676874736a6174747269627574657382a26a74726169745f747970656a4261636b67726f756e646576616c7565644e617679a26a74726169745f74797065684c6f636174696f6e6576616c75657825416c6578616e647269612c2056697267696e6961202f2057617368696e67746f6e2c2044436a70726f70657274696573a16863617465676f72797647656e6572617469766520417274202f204c69676874', 'hex');
    const d = deriveMetadata(md, 'Liberty Lights', 'image/png');
    expect(d.title).toBe('Liberty Lights #7');
    expect(d.isNews).toBe(false);
    expect(d.tags).toEqual(['Background: Navy']);
    expect(d.categories).toEqual(['Generative Art / Light', 'Generative Art', 'Light']);
    expect(d.locations).toEqual(expect.arrayContaining(['Alexandria, Virginia / Washington, DC', 'Virginia', 'DC']));
  });

  it('cleans control characters and rejects impossible dates', () => {
    const md = Buffer.from('a2657469746c65684869e280ae0a210964646174656a323032362d30322d3330', 'hex');
    const d = deriveMetadata(md, null, null);
    expect(d.title).toBe('Hi !');
    expect(d.date).toBeNull();
  });
});

describe('ord curses and charms', () => {
  const base: CurseInput = { flags: [], metadataBytes: 0, parentCount: 0, inputIndex: 0, envelopeIndex: 0, hasPointer: false, existingOnBoost: 0, initialCursed: false };

  it('curses metadata split over repeated tags, like ord-globalboost (-611)', () => {
    expect(ordCurse({ ...base, metadataBytes: 1638 })).toBe('duplicate_field');
    expect(ordCurse({ ...base, metadataBytes: 520 })).toBeNull();
    expect(ordCurse({ ...base, parentCount: 2 })).toBe('duplicate_field');
  });

  it('follows ord\'s order of curses', () => {
    expect(ordCurse({ ...base, flags: ['pushnum', 'unrecognized_even_field'] })).toBe('unrecognized_even_field');
    expect(ordCurse({ ...base, inputIndex: 1, hasPointer: true })).toBe('not_in_first_input');
    expect(ordCurse({ ...base, envelopeIndex: 1 })).toBe('not_at_offset_zero');
    expect(ordCurse({ ...base, hasPointer: true })).toBe('pointer');
    expect(ordCurse({ ...base, flags: ['pushnum'] })).toBe('pushnum');
  });

  it('curses a reinscription unless the first inscription on that boost was cursed', () => {
    expect(ordCurse({ ...base, existingOnBoost: 1, initialCursed: false })).toBe('reinscription');
    expect(ordCurse({ ...base, existingOnBoost: 1, initialCursed: true })).toBeNull();
    expect(ordCurse({ ...base, existingOnBoost: 2, initialCursed: true })).toBe('reinscription');
  });

  it('gives cursed before the jubilee and vindicated after', () => {
    const c = { curse: 'duplicate_field', reinscription: false, chain: 'main' as const, lost: false, burned: false, boost: null, rarity: null, boostHeight: null };
    expect(charms({ ...c, genesisHeight: 612_596 })).toEqual(['cursed']);
    expect(charms({ ...c, genesisHeight: 900_000 })).toEqual(['vindicated']);
    expect(charms({ ...c, curse: null, genesisHeight: 1, lost: true, boost: 1_234_321, rarity: 'uncommon', boostHeight: 9 })).toEqual(['lost', 'palindrome', 'nineball', 'uncommon']);
    expect(charms({ ...c, curse: null, genesisHeight: 1, boost: 300_000_000, rarity: 'common', boostHeight: 3 })).toEqual(['coin']);
  });
});

describe('Ethereum teleburn address', () => {
  it('matches ord-globalboost for -611 and -610', () => {
    expect(teleburnAddress('f4ef66f3d5f5aed50617b443e11d7b09ebe2b0794a29f894d0bff37d7b7e29aei0')).toBe('0x8ddFEfCd3e6a151607fA544881bb554116C768CC');
    expect(teleburnAddress('9585a1108a5dca2da5defa13fc334ca1bb320c7e266d5893c2450e2db0597f46i0')).toBe('0x474584fD182D937b0B9Aa797452c5B5F4593De66');
  });
  it('matches ord\'s own test vector', () => {
    // ord: src/teleburn.rs
    expect(teleburnAddress('6fb976ab49dcec017f1e201e84395983204ae1a7c2abf7ced0a85d692e442799i0')).toBe('0xe43A06530BdF8A4e067581f48Fae3b535559dA9e');
  });
  it('rejects malformed ids', () => {
    expect(teleburnAddress('nope')).toBeNull();
  });
});

describe('on-chain messages', () => {
  it('decodes text, JSON and runestones', () => {
    const text = '6a' + '0b' + Buffer.from('hello world').toString('hex');
    expect(decodeMessage(text)).toMatchObject({ text: 'hello world', protocol: 'text' });
    const json = Buffer.from('{"t":"news"}');
    expect(decodeMessage('6a4c' + json.length.toString(16).padStart(2, '0') + json.toString('hex'))).toMatchObject({ text: '{"t":"news"}', protocol: 'json' });
    expect(decodeMessage('6a5d0814011400')).toMatchObject({ protocol: 'runestone', text: null });
    expect(decodeMessage('6a02ff00')).toMatchObject({ text: null, protocol: null, pushes: ['ff00'] });
    expect(decodeMessage('6a')).toMatchObject({ pushes: [], text: null });
    // API responses describe a data output by its pushes.
    expect(messageAsm('6a0568656c6c6f')).toBe('data 68656c6c6f');
    expect(messageAsm('6a')).toBe('data');
  });
});
