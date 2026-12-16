/**
 * Small CBOR (RFC 8949) decoder for inscription metadata (ord tag 5).
 *
 * The result is plain JSON so it can be stored in PostgreSQL (jsonb) and sent
 * to browsers as it is:
 * - byte strings become { "@bytes": "<hex>" }
 * - integers outside JavaScript's safe range become decimal strings
 * - map keys that are not text become their JSON text ("1", "[1,2]")
 * - tags keep their value (tag 0/1 dates and bignums included) without the tag number
 * - undefined and other simple values become null; NaN and infinities become strings
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export class CborError extends Error {}

const MAX_DEPTH = 64;
const MAX_ITEMS = 100_000;

export function decodeCbor(input: Uint8Array): Json {
  const buf = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  let pos = 0;
  let items = 0;

  const need = (n: number) => {
    if (pos + n > buf.length) throw new CborError('unexpected end of data');
  };

  // Returns the argument of a head as a bigint (lengths and integers can be up to 64 bits).
  const argument = (info: number): bigint | null => {
    if (info < 24) return BigInt(info);
    if (info === 24) { need(1); return BigInt(buf[pos++]); }
    if (info === 25) { need(2); const v = buf.readUInt16BE(pos); pos += 2; return BigInt(v); }
    if (info === 26) { need(4); const v = buf.readUInt32BE(pos); pos += 4; return BigInt(v); }
    if (info === 27) { need(8); const v = buf.readBigUInt64BE(pos); pos += 8; return v; }
    if (info === 31) return null; // indefinite length
    throw new CborError(`reserved additional information ${info}`);
  };

  const length = (arg: bigint | null): number | null => {
    if (arg === null) return null;
    if (arg > BigInt(buf.length - pos) * 9n + 64n) throw new CborError('length exceeds the data');
    return Number(arg);
  };

  const intJson = (v: bigint): Json => (v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString());

  const BREAK = Symbol('break');

  const item = (depth: number): Json | typeof BREAK => {
    if (depth > MAX_DEPTH) throw new CborError('nested too deeply');
    if (++items > MAX_ITEMS) throw new CborError('too many items');
    need(1);
    const head = buf[pos++];
    const major = head >> 5;
    const info = head & 0x1f;

    switch (major) {
      case 0: {
        const v = argument(info);
        if (v === null) throw new CborError('indefinite integer');
        return intJson(v);
      }
      case 1: {
        const v = argument(info);
        if (v === null) throw new CborError('indefinite integer');
        return intJson(-1n - v);
      }
      case 2:
      case 3: {
        const len = length(argument(info));
        let bytes: Buffer;
        if (len === null) {
          const parts: Buffer[] = [];
          for (;;) {
            need(1);
            if (buf[pos] === 0xff) { pos++; break; }
            const chunkHead = buf[pos++];
            if (chunkHead >> 5 !== major) throw new CborError('bad chunk in indefinite string');
            const n = length(argument(chunkHead & 0x1f));
            if (n === null) throw new CborError('nested indefinite string');
            need(n);
            parts.push(buf.subarray(pos, pos + n));
            pos += n;
          }
          bytes = Buffer.concat(parts);
        } else {
          need(len);
          bytes = buf.subarray(pos, pos + len);
          pos += len;
        }
        return major === 2 ? { '@bytes': bytes.toString('hex') } : bytes.toString('utf8');
      }
      case 4: {
        const len = length(argument(info));
        const out: Json[] = [];
        if (len === null) {
          for (;;) {
            const v = item(depth + 1);
            if (v === BREAK) break;
            out.push(v);
          }
        } else {
          for (let i = 0; i < len; i++) {
            const v = item(depth + 1);
            if (v === BREAK) throw new CborError('unexpected break');
            out.push(v);
          }
        }
        return out;
      }
      case 5: {
        const len = length(argument(info));
        const out: { [key: string]: Json } = {};
        const read = (): boolean => {
          const k = item(depth + 1);
          if (k === BREAK) return false;
          const v = item(depth + 1);
          if (v === BREAK) throw new CborError('map key without a value');
          const key = typeof k === 'string' ? k : JSON.stringify(k);
          // A plain object would turn "__proto__" into a prototype change.
          Object.defineProperty(out, key, { value: v, enumerable: true, writable: true, configurable: true });
          return true;
        };
        if (len === null) {
          while (read());
        } else {
          for (let i = 0; i < len; i++) if (!read()) throw new CborError('unexpected break');
        }
        return out;
      }
      case 6: {
        const tag = argument(info);
        if (tag === null) throw new CborError('indefinite tag');
        const v = item(depth + 1);
        if (v === BREAK) throw new CborError('unexpected break');
        // Bignums: show the number itself.
        if ((tag === 2n || tag === 3n) && v && typeof v === 'object' && '@bytes' in v) {
          const hex = (v as { '@bytes': string })['@bytes'];
          const n = hex ? BigInt('0x' + hex) : 0n;
          return intJson(tag === 2n ? n : -1n - n);
        }
        return v;
      }
      default: {
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22 || info === 23) return null;
        if (info === 31) return BREAK;
        if (info === 24) { need(1); pos++; return null; }
        let f: number;
        if (info === 25) { need(2); f = halfToFloat(buf.readUInt16BE(pos)); pos += 2; }
        else if (info === 26) { need(4); f = buf.readFloatBE(pos); pos += 4; }
        else if (info === 27) { need(8); f = buf.readDoubleBE(pos); pos += 8; }
        else if (info < 20) return null;
        else throw new CborError(`reserved simple value ${info}`);
        return Number.isFinite(f) ? f : String(f);
      }
    }
  };

  const value = item(0);
  if (value === BREAK) throw new CborError('unexpected break');
  if (pos !== buf.length) throw new CborError(`${buf.length - pos} bytes left after the first item`);
  return value;
}

function halfToFloat(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >> 10) & 0x1f;
  const frac = h & 0x3ff;
  if (exp === 0) return sign * 2 ** -14 * (frac / 1024);
  if (exp === 31) return frac ? NaN : sign * Infinity;
  return sign * 2 ** (exp - 15) * (1 + frac / 1024);
}

/** Decodes CBOR, returning null instead of throwing (metadata from the chain can be anything). */
export function tryDecodeCbor(input: Uint8Array | null | undefined): { value: Json; error: null } | { value: null; error: string } {
  if (!input || input.length === 0) return { value: null, error: 'empty' };
  try {
    return { value: decodeCbor(input), error: null };
  } catch (err) {
    return { value: null, error: (err as Error).message };
  }
}
