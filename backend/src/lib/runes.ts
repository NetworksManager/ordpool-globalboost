/**
 * Runestone decoder (display only, no balance accounting).
 *
 * A runestone is the first data output whose script continues with OP_13, followed by
 * data pushes. The pushes are concatenated and read as LEB128 integers:
 * tag/value pairs, then (after tag 0) edicts in groups of four.
 */
import { OP, parseScript } from './script.js';

const Tag = {
  Body: 0n,
  Divisibility: 1n,
  Flags: 2n,
  Spacers: 3n,
  Rune: 4n,
  Symbol: 5n,
  Premine: 6n,
  Cap: 8n,
  Amount: 10n,
  HeightStart: 12n,
  HeightEnd: 14n,
  OffsetStart: 16n,
  OffsetEnd: 18n,
  Mint: 20n,
  Pointer: 22n,
  Cenotaph: 126n,
  Nop: 127n,
} as const;

const Flag = { Etching: 0n, Terms: 1n, Turbo: 2n, Cenotaph: 127n } as const;
const MAX_U128 = (1n << 128n) - 1n;

export interface RuneEdict {
  id: string; // block:tx
  amount: string;
  output: number;
}

export interface DecodedRunestone {
  cenotaph: boolean;
  cenotaphReasons: string[];
  etching?: {
    rune?: string;
    spacedRune?: string;
    divisibility?: number;
    symbol?: string;
    premine?: string;
    turbo: boolean;
    terms?: {
      amount?: string;
      cap?: string;
      height?: [string | null, string | null];
      offset?: [string | null, string | null];
    };
  };
  mint?: string;
  pointer?: number;
  edicts: RuneEdict[];
}

function leb128(payload: Buffer): { values: bigint[]; error?: string } {
  const values: bigint[] = [];
  let i = 0;
  while (i < payload.length) {
    let n = 0n;
    let shift = 0n;
    let done = false;
    for (let k = 0; k < 19 && i < payload.length; k++) {
      const byte = BigInt(payload[i++]);
      const value = byte & 0x7fn;
      if (k === 18 && (value >> 2n) !== 0n) return { values, error: 'varint_overflow' };
      n |= value << shift;
      if ((byte & 0x80n) === 0n) {
        done = true;
        break;
      }
      shift += 7n;
    }
    if (!done) return { values, error: 'varint_truncated' };
    values.push(n);
  }
  return { values };
}

export function runeName(n: bigint): string {
  if (n === MAX_U128) return 'BCGDENLQRQWDSLRUGSNLBTMFIJAV';
  let x = n + 1n;
  let s = '';
  while (x > 0n) {
    s = String.fromCharCode(65 + Number((x - 1n) % 26n)) + s;
    x = (x - 1n) / 26n;
  }
  return s;
}

function spaced(name: string, spacers: bigint): string {
  let out = '';
  for (let i = 0; i < name.length; i++) {
    out += name[i];
    if (i < name.length - 1 && ((spacers >> BigInt(i)) & 1n) === 1n) out += '•';
  }
  return out;
}

/** Finds and decodes the runestone in a transaction's outputs, if any. */
export function decodeRunestone(outputScriptsHex: string[]): DecodedRunestone | null {
  for (const hex of outputScriptsHex) {
    const script = Buffer.from(hex, 'hex');
    if (script.length < 2 || script[0] !== OP.OP_RETURN || script[1] !== OP.OP_13) continue;
    const reasons: string[] = [];
    const ins = parseScript(script.subarray(2));
    const chunks: Buffer[] = [];
    if (!ins) reasons.push('invalid_script');
    else {
      for (const x of ins) {
        if (x.kind !== 'push') {
          reasons.push('opcode');
          break;
        }
        chunks.push(x.data);
      }
    }
    return decodePayload(Buffer.concat(chunks), outputScriptsHex.length, reasons);
  }
  return null;
}

function decodePayload(payload: Buffer, outputCount: number, reasons: string[]): DecodedRunestone {
  const { values, error } = leb128(payload);
  if (error) reasons.push(error);

  const fields = new Map<bigint, bigint[]>();
  const edicts: RuneEdict[] = [];
  let i = 0;
  for (; i < values.length; i += 2) {
    const tag = values[i];
    if (tag === Tag.Body) {
      let block = 0n;
      let tx = 0n;
      const rest = values.slice(i + 1);
      if (rest.length % 4 !== 0) reasons.push('trailing_integers');
      for (let k = 0; k + 3 < rest.length; k += 4) {
        const [db, dt, amount, output] = rest.slice(k, k + 4);
        if (db === 0n) tx += dt;
        else {
          block += db;
          tx = dt;
        }
        if (output > BigInt(outputCount)) reasons.push('edict_output');
        edicts.push({ id: `${block}:${tx}`, amount: amount.toString(), output: Number(output) });
      }
      break;
    }
    if (i + 1 >= values.length) {
      reasons.push('truncated_field');
      break;
    }
    const list = fields.get(tag) ?? [];
    list.push(values[i + 1]);
    fields.set(tag, list);
  }

  const take = (tag: bigint): bigint | undefined => {
    const list = fields.get(tag);
    if (!list || list.length === 0) return undefined;
    const v = list.shift()!;
    if (list.length === 0) fields.delete(tag);
    return v;
  };

  const flags = take(Tag.Flags) ?? 0n;
  const has = (f: bigint) => ((flags >> f) & 1n) === 1n;
  const out: DecodedRunestone = { cenotaph: false, cenotaphReasons: reasons, edicts };

  if (has(Flag.Etching)) {
    const rune = take(Tag.Rune);
    const spacers = take(Tag.Spacers) ?? 0n;
    const divisibility = take(Tag.Divisibility);
    const symbol = take(Tag.Symbol);
    const premine = take(Tag.Premine);
    const name = rune !== undefined ? runeName(rune) : undefined;
    out.etching = {
      rune: name,
      spacedRune: name ? spaced(name, spacers) : undefined,
      divisibility: divisibility !== undefined ? Number(divisibility) : undefined,
      symbol: symbol !== undefined && symbol <= 0x10ffffn ? String.fromCodePoint(Number(symbol)) : undefined,
      premine: premine?.toString(),
      turbo: has(Flag.Turbo),
    };
    if (divisibility !== undefined && divisibility > 38n) reasons.push('divisibility');
    if (has(Flag.Terms)) {
      const str = (v: bigint | undefined) => (v === undefined ? null : v.toString());
      out.etching.terms = {
        amount: take(Tag.Amount)?.toString(),
        cap: take(Tag.Cap)?.toString(),
        height: [str(take(Tag.HeightStart)), str(take(Tag.HeightEnd))],
        offset: [str(take(Tag.OffsetStart)), str(take(Tag.OffsetEnd))],
      };
    }
  }

  const mintBlock = take(Tag.Mint);
  const mintTx = take(Tag.Mint);
  if (mintBlock !== undefined && mintTx !== undefined) out.mint = `${mintBlock}:${mintTx}`;
  const pointer = take(Tag.Pointer);
  if (pointer !== undefined) {
    if (pointer >= BigInt(outputCount)) reasons.push('pointer');
    out.pointer = Number(pointer);
  }

  if (has(Flag.Cenotaph) || fields.has(Tag.Cenotaph)) reasons.push('cenotaph_flag');
  const knownFlags = (1n << Flag.Etching) | (1n << Flag.Terms) | (1n << Flag.Turbo);
  if ((flags & ~knownFlags) !== 0n) reasons.push('unrecognized_flag');
  for (const tag of fields.keys()) {
    if (tag % 2n === 0n && tag !== Tag.Nop) reasons.push('unrecognized_even_tag');
  }

  out.cenotaph = reasons.length > 0;
  out.cenotaphReasons = [...new Set(reasons)];
  return out;
}
