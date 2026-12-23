/**
 * Fields the explorer derives from an inscription's envelope so people can
 * browse and filter by them: decoded metadata, title, categories, locations,
 * tags, the "news" flag, ord's curse and charms, and the Ethereum teleburn
 * address. Everything here is pure (no database) so it is easy to test.
 */
import { createHash } from 'node:crypto';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { tryDecodeCbor, type Json } from './cbor.js';
import type { ChainName } from './chain.js';

/** Bump when the derivation below changes; the indexer then recomputes stored rows. */
export const DERIVED_VERSION = 1;

const MAX_TEXT = 300;
const MAX_LIST = 64;

export interface DerivedMetadata {
  /** Metadata decoded to JSON (null when absent or not valid CBOR). */
  json: Json | null;
  /** Why the metadata could not be decoded, when it is present but invalid. */
  error: string | null;
  title: string | null;
  /** The metadata's own date (YYYY-MM-DD), not the block time. */
  date: string | null;
  categories: string[];
  locations: string[];
  tags: string[];
  /** A "Today's Major Events" style news inscription (from the Google News RSS flow). */
  isNews: boolean;
}

type Obj = { [key: string]: Json };
const isObj = (v: Json | undefined): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** A short, single-line string from a metadata value, or null. */
export function cleanText(v: Json | undefined): string | null {
  if (typeof v === 'number' || typeof v === 'boolean') v = String(v);
  if (typeof v !== 'string') return null;
  // Collapse whitespace and drop control characters (including bidi overrides).
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) : s;
}

function pushUnique(list: string[], v: Json | undefined, split: 'category' | 'location' | null = null) {
  const items = Array.isArray(v) ? v : [v];
  const add = (s: string | null) => {
    if (s && list.length < MAX_LIST && !list.some((x) => x.toLowerCase() === s.toLowerCase())) list.push(s);
  };
  for (const item of items) {
    const s = cleanText(item);
    add(s);
    if (!s || !split) continue;
    // "Conflict / Middle East" is also filed under "Conflict" and "Middle East", and
    // "Huining County, Gansu Province, China" under "China", so broader filters find it.
    const parts = s.split(/\s*\/\s*/).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) parts.forEach(add);
    if (split === 'location') {
      for (const part of parts) {
        const comma = part.split(/\s*,\s*/).filter(Boolean);
        if (comma.length > 1) add(comma[comma.length - 1]);
      }
    }
  }
}

/** Case-insensitive lookup of a key in a metadata object. */
function get(o: Obj, ...keys: string[]): Json | undefined {
  for (const k of keys) {
    if (k in o) return o[k];
    const found = Object.keys(o).find((x) => x.toLowerCase() === k.toLowerCase());
    if (found) return o[found];
  }
  return undefined;
}

function isoDate(v: Json | undefined): string | null {
  const s = cleanText(v);
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${m[1]}-${m[2]}-${m[3]}`) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

const NEWS_TITLE = /today'?s\s+(major\s+)?events/i;
const NEWS_METAPROTOCOL = /today'?s\s+events|google\s+news|news\s+feed/i;

export function deriveMetadata(metadata: Uint8Array | null, metaprotocol: string | null, contentType: string | null): DerivedMetadata {
  const out: DerivedMetadata = { json: null, error: null, title: null, date: null, categories: [], locations: [], tags: [], isNews: false };
  if (metadata && metadata.length) {
    const decoded = tryDecodeCbor(metadata);
    out.json = decoded.value;
    out.error = decoded.error;
  }
  const m = out.json;
  let events: Json[] = [];
  if (isObj(m)) {
    out.title = cleanText(get(m, 'title', 'name', 'headline'));
    out.date = isoDate(get(m, 'date', 'published', 'pubDate'));
    pushUnique(out.categories, get(m, 'category', 'categories'), 'category');
    pushUnique(out.locations, get(m, 'location', 'locations', 'place'), 'location');
    pushUnique(out.tags, get(m, 'tags', 'keywords'));
    const props = get(m, 'properties');
    if (isObj(props)) {
      pushUnique(out.categories, get(props, 'category', 'categories'), 'category');
      pushUnique(out.locations, get(props, 'location'), 'location');
    }
    const ev = get(m, 'events', 'items', 'articles');
    if (Array.isArray(ev)) events = ev;
    for (const e of events) {
      if (!isObj(e)) continue;
      pushUnique(out.categories, get(e, 'category', 'categories'), 'category');
      pushUnique(out.locations, get(e, 'location', 'locations'), 'location');
    }
    // Collection-style traits: [{trait_type: "Background", value: "Blue"}] become "Background: Blue".
    const attrs = get(m, 'attributes', 'traits');
    if (Array.isArray(attrs)) {
      for (const a of attrs) {
        if (!isObj(a)) continue;
        const k = cleanText(get(a, 'trait_type', 'type', 'key', 'name'));
        const v = cleanText(get(a, 'value'));
        if (k && v) {
          if (k.toLowerCase() === 'category') pushUnique(out.categories, v, 'category');
          else if (k.toLowerCase() === 'location') pushUnique(out.locations, v, 'location');
          else pushUnique(out.tags, `${k}: ${v}`);
        }
      }
    }
  }
  const mp = metaprotocol ?? '';
  const titleIsNews = !!out.title && NEWS_TITLE.test(out.title);
  const mpIsNews = NEWS_METAPROTOCOL.test(mp);
  const hasEvents = events.some((e) => isObj(e) && (get(e, 'summary') !== undefined || get(e, 'title') !== undefined));
  // A dated list of events on an HTML page is the shape of the Google News RSS flow, whatever its title.
  out.isNews = titleIsNews || mpIsNews || (hasEvents && !!out.date && /^text\/html/i.test(contentType ?? ''));
  return out;
}

// ---- ord curses, numbers and charms ----

/** ord's jubilee: from this height curses no longer make inscription numbers negative. */
const JUBILEE: Record<ChainName, number> = { main: 824_544, test: 2_544_192, signet: 175_392, regtest: 110 };

export function jubileeHeight(chain: ChainName): number {
  const override = Number(process.env.ORD_JUBILEE_HEIGHT);
  if (Number.isInteger(override) && override >= 0 && process.env.ORD_JUBILEE_HEIGHT !== '') return override;
  return JUBILEE[chain] ?? JUBILEE.main;
}

export interface CurseInput {
  /** Envelope flags from the parser (pushnum, incomplete_field, unrecognized_even_field, duplicate_field). */
  flags: string[];
  /** Size of the metadata field: over 520 bytes means it was split over repeated tags. */
  metadataBytes: number;
  parentCount: number;
  inputIndex: number;
  /** The `i` part of the inscription id: more than 0 means it is not the first envelope at offset zero. */
  envelopeIndex: number;
  hasPointer: boolean;
  /**
   * Inscriptions already on the boost this one lands on (found in the transaction's inputs).
   * `initialCursed` says whether the first of them was cursed.
   */
  existingOnBoost: number;
  initialCursed: boolean;
}

/**
 * The curse ord (and ord-globalboost) gives an inscription, in ord's order of
 * precedence, or null. ord counts any repeated tag as a duplicate field, which
 * includes metadata split into 520-byte pushes and more than one parent.
 */
export function ordCurse(c: CurseInput): string | null {
  if (c.flags.includes('unrecognized_even_field')) return 'unrecognized_even_field';
  if (c.flags.includes('duplicate_field') || c.metadataBytes > 520 || c.parentCount > 1) return 'duplicate_field';
  if (c.flags.includes('incomplete_field')) return 'incomplete_field';
  if (c.inputIndex !== 0) return 'not_in_first_input';
  if (c.envelopeIndex !== 0) return 'not_at_offset_zero';
  if (c.hasPointer) return 'pointer';
  if (c.flags.includes('pushnum')) return 'pushnum';
  if (c.existingOnBoost > 1) return 'reinscription';
  if (c.existingOnBoost === 1 && !c.initialCursed) return 'reinscription';
  return null;
}

export const CHARM_ICONS: Record<string, string> = {
  coin: '🪙', cursed: '👹', epic: '🪻', legendary: '🌝', lost: '🤔', mythic: '🎃', nineball: '9️⃣',
  palindrome: '🦋', rare: '🧿', reinscription: '♻️', unbound: '🔓', uncommon: '🌱', vindicated: '❤️‍🔥', burned: '🔥',
};

export interface CharmInput {
  curse: string | null;
  /** Another inscription was already on this boost when it was inscribed. */
  reinscription: boolean;
  genesisHeight: number;
  chain: ChainName;
  lost: boolean;
  burned: boolean;
  boost: number | null;
  rarity: string | null;
  boostHeight: number | null;
}

/** ord's charms for an inscription, in ord's display order. */
export function charms(c: CharmInput): string[] {
  const out = new Set<string>();
  const jubilant = c.genesisHeight >= jubileeHeight(c.chain);
  if (c.curse) out.add(jubilant ? 'vindicated' : 'cursed');
  if (c.reinscription) out.add('reinscription');
  if (c.curse === 'unrecognized_even_field') out.add('unbound');
  if (c.lost) out.add('lost');
  if (c.burned) out.add('burned');
  if (c.boost !== null) {
    const s = String(c.boost);
    if (s === [...s].reverse().join('')) out.add('palindrome');
    if (c.boost % 100_000_000 === 0) out.add('coin');
    if (c.boostHeight === 9) out.add('nineball');
    if (c.rarity && c.rarity !== 'common') out.add(c.rarity);
  }
  return [...out];
}

export function charmList(names: string[]): { name: string; icon: string }[] {
  return names.map((name) => ({ name, icon: CHARM_ICONS[name] ?? '✦' }));
}

// ---- Ethereum teleburn ----

/**
 * ord's Ethereum teleburn address for an inscription: the first 20 bytes of
 * SHA-256 over the inscription id (txid bytes in internal order, then the index
 * as a 4-byte little-endian number), EIP-55 checksummed.
 */
export function teleburnAddress(id: string): string | null {
  const m = /^([0-9a-f]{64})i(\d+)$/i.exec(id);
  if (!m) return null;
  const txid = Buffer.from(m[1], 'hex').reverse();
  const index = Number(m[2]);
  if (!Number.isSafeInteger(index) || index > 0xffffffff) return null;
  const le = Buffer.alloc(4);
  le.writeUInt32LE(index);
  const digest = createHash('sha256').update(Buffer.concat([txid, le])).digest();
  const hex = digest.subarray(0, 20).toString('hex');
  const hash = Buffer.from(keccak_256(Buffer.from(hex, 'ascii'))).toString('hex');
  let out = '0x';
  for (let i = 0; i < 40; i++) out += parseInt(hash[i], 16) >= 8 ? hex[i].toUpperCase() : hex[i];
  return out;
}

// ---- On-chain messages (data outputs) ----

export interface MessageData {
  /** Data pushes of the output, hex. */
  pushes: string[];
  /** The pushes joined as text when they are readable UTF-8, otherwise null. */
  text: string | null;
  /** A best guess at the protocol, from well-known prefixes. */
  protocol: string | null;
}

/** Decodes the script of a data output (hex starting with 6a) into its message. */
export function decodeMessage(scriptHex: string): MessageData {
  const b = Buffer.from(scriptHex, 'hex');
  const pushes: Buffer[] = [];
  let i = 1;
  let protocol: string | null = null;
  if (b[1] === 0x5d) protocol = 'runestone';
  while (i < b.length) {
    const op = b[i++];
    let n = -1;
    if (op >= 0x01 && op <= 0x4b) n = op;
    else if (op === 0x4c) n = b[i++];
    else if (op === 0x4d) { n = b.readUInt16LE(i); i += 2; }
    else if (op === 0x4e) { n = b.readUInt32LE(i); i += 4; }
    else if (op === 0x00) { pushes.push(Buffer.alloc(0)); continue; }
    else continue; // opcodes such as OP_13 (runestones) carry no data
    if (n < 0 || i + n > b.length) break;
    pushes.push(b.subarray(i, i + n));
    i += n;
  }
  const joined = Buffer.concat(pushes);
  let text: string | null = null;
  if (joined.length && protocol === null) {
    const s = joined.toString('utf8');
    // Readable when it round-trips and has no control characters other than whitespace.
    if (Buffer.from(s, 'utf8').equals(joined) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s)) text = s;
  }
  if (!protocol && text) {
    if (/^omni/i.test(text)) protocol = 'omni';
    else if (/^(https?:\/\/|www\.)/i.test(text)) protocol = 'link';
    else if (/^\s*[{[]/.test(text)) protocol = 'json';
    else protocol = 'text';
  }
  return { pushes: pushes.map((p) => p.toString('hex')), text, protocol };
}

/** A short description of a data output's script for API responses: "data" followed by its pushes. */
export function messageAsm(scriptHex: string): string {
  const { pushes } = decodeMessage(scriptHex);
  return ['data', ...pushes.filter((x) => x.length > 0)].join(' ');
}
