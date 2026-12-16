/**
 * Inscription building for the inscribe tool: envelope, size and fee estimate,
 * and the two-step commit/reveal with a temporary key that lives only in this
 * browser tab (and in the recovery file the user downloads).
 *
 * Keys:
 * - reveal key: signs the script path that reveals the inscription
 * - recovery key: the Taproot internal key, so the commit output can be swept
 *   back by key path without revealing anything
 * OP_RETURN outputs are never written here: they are reserved for the news flow.
 */
import * as btc from '@scure/btc-signer';
import { p2tr_ord_reveal, OutOrdinalReveal, type Inscription } from 'micro-ordinals';
import { CBOR } from 'micro-ordinals/cbor.js';
import { hex, base64 } from '@scure/base';
import { pubSchnorr, randomPrivateKeyBytes } from '@scure/btc-signer/utils.js';

export type ChainName = 'main' | 'test' | 'signet' | 'regtest';

export interface BstyNetwork {
  bech32: string;
  pubKeyHash: number;
  scriptHash: number;
  wif: number;
}

/** GlobalBoost address parameters (src/kernel/chainparams.cpp in GlobalBoost-Y). */
export const NETWORKS: Partial<Record<ChainName, BstyNetwork>> = {
  main: { bech32: 'gb', pubKeyHash: 77, scriptHash: 139, wif: 128 },
  regtest: { bech32: 'gbrt', pubKeyHash: 111, scriptHash: 196, wif: 239 },
};

/** Boosts that must stay with an inscription output (dust limit). */
export const MIN_POSTAGE = 546;
export const DEFAULT_POSTAGE = 10_000;
/** Largest body this tool writes: a standard transaction is at most 400,000 weight units. */
export const MAX_BODY = 380_000;
/** ord-globalboost counts metadata over one push (520 bytes) as a duplicate field: cursed until the jubilee. */
export const METADATA_PUSH = 520;
export const MIN_FEE_RATE = 1;

export interface InscriptionInput {
  contentType: string | null;
  body: Uint8Array;
  metadata: unknown | null;
  metaprotocol: string | null;
  delegate: string | null;
  parents: string[];
}

const ID_RE = /^[0-9a-f]{64}i\d+$/;

export function toInscription(i: InscriptionInput): Inscription {
  const tags: Inscription['tags'] = {};
  if (i.contentType) tags.contentType = i.contentType;
  if (i.metaprotocol) tags.metaprotocol = i.metaprotocol;
  if (i.metadata !== null && i.metadata !== undefined) tags.metadata = i.metadata;
  if (i.delegate) tags.delegate = i.delegate as never;
  if (i.parents.length) tags.parent = i.parents as never;
  return { tags, body: i.body };
}

export function metadataBytes(metadata: unknown | null): number {
  if (metadata === null || metadata === undefined) return 0;
  return CBOR.encode(metadata).length;
}

export function validateId(id: string): boolean {
  return ID_RE.test(id);
}

export function validateAddress(address: string, net: BstyNetwork): string | null {
  try {
    btc.Address(net).decode(address.trim());
    return null;
  } catch {
    return `Not a valid ${net.bech32 === 'gb' ? 'GlobalBoost' : 'regtest'} address.`;
  }
}

export function isTaproot(address: string, net: BstyNetwork): boolean {
  return address.trim().toLowerCase().startsWith(`${net.bech32}1p`);
}

interface Commit {
  payment: ReturnType<typeof btc.p2tr>;
  leafScript: Uint8Array;
}

function commitFor(revealPub: Uint8Array, recoveryPub: Uint8Array, inscription: Inscription, net: BstyNetwork): Commit {
  const leaf = p2tr_ord_reveal(revealPub, [inscription]);
  return { payment: btc.p2tr(recoveryPub, leaf, net, false, [OutOrdinalReveal]), leafScript: leaf.script };
}

function commitFromLeaf(leafScript: Uint8Array, recoveryPub: Uint8Array, net: BstyNetwork) {
  return btc.p2tr(recoveryPub, { script: leafScript }, net, false, [OutOrdinalReveal]);
}

export interface Outputs {
  destination: string;
  postage: number;
  /** Where boosts beyond postage + fee go; defaults to the destination. */
  change?: string | null;
}

function revealTx(commit: ReturnType<typeof btc.p2tr>, utxo: { txid: string; vout: number; value: number }, outs: { address: string; amount: number }[], net: BstyNetwork) {
  const tx = new btc.Transaction({ customScripts: [OutOrdinalReveal] });
  tx.addInput({ ...commit, txid: utxo.txid, index: utxo.vout, witnessUtxo: { script: commit.script, amount: BigInt(utxo.value) } });
  for (const o of outs) tx.addOutputAddress(o.address, BigInt(o.amount), net);
  return tx;
}

/** vsize of the reveal transaction, measured on a dummy signed copy. */
export function revealVsize(input: InscriptionInput, outs: Outputs, net: BstyNetwork, withChange = false): number {
  const reveal = randomPrivateKeyBytes();
  const recovery = randomPrivateKeyBytes();
  const { payment } = commitFor(pubSchnorr(reveal), pubSchnorr(recovery), toInscription(input), net);
  const o = [{ address: outs.destination, amount: outs.postage }];
  if (withChange) o.push({ address: outs.change || outs.destination, amount: 10_000 });
  const tx = revealTx(payment, { txid: '11'.repeat(32), vout: 0, value: 100_000_000 }, o, net);
  tx.sign(reveal, undefined, new Uint8Array(32));
  tx.finalize();
  return tx.vsize;
}

export interface Estimate {
  vsize: number;
  fee: number;
  /** Boosts to send to the commit address: postage plus the reveal fee. */
  commitAmount: number;
  scriptBytes: number;
}

export function estimate(input: InscriptionInput, outs: Outputs, feeRate: number, net: BstyNetwork): Estimate {
  const vsize = revealVsize(input, outs, net);
  const fee = Math.ceil(vsize * feeRate);
  const scriptBytes = p2tr_ord_reveal(new Uint8Array(32).fill(2), [toInscription(input)]).script.length;
  return { vsize, fee, commitAmount: outs.postage + fee, scriptBytes };
}

// ---- Sessions (direct inscribing) ----

export interface Session {
  network: ChainName;
  net: BstyNetwork;
  revealKey: Uint8Array;
  recoveryKey: Uint8Array;
  leafScript: Uint8Array;
  commitAddress: string;
  outputs: Outputs;
  feeRate: number;
  estimate: Estimate;
  /** What is inscribed, kept to show it again after resuming from a recovery file. */
  summary: { contentType: string | null; bodyBytes: number; metaprotocol: string | null; title: string | null };
  createdAt: number;
}

export function createSession(input: InscriptionInput, outs: Outputs, feeRate: number, network: ChainName, title: string | null): Session {
  const net = NETWORKS[network];
  if (!net) throw new Error(`Inscribing here is not available on ${network}.`);
  if (input.parents.length) throw new Error('Inscriptions with a parent need the parent in the same transaction: use the GlobalBoost Wallet, which holds it.');
  const revealKey = randomPrivateKeyBytes();
  const recoveryKey = randomPrivateKeyBytes();
  const { payment, leafScript } = commitFor(pubSchnorr(revealKey), pubSchnorr(recoveryKey), toInscription(input), net);
  return {
    network,
    net,
    revealKey,
    recoveryKey,
    leafScript,
    commitAddress: payment.address!,
    outputs: outs,
    feeRate,
    estimate: estimate(input, outs, feeRate, net),
    summary: { contentType: input.contentType, bodyBytes: input.body.length, metaprotocol: input.metaprotocol, title },
    createdAt: Math.floor(Date.now() / 1000),
  };
}

const FILE_APP = 'ordpool-globalboost-inscribe';

/** The recovery file: everything needed to reveal or sweep the commit output later. */
export function recoveryFile(s: Session): string {
  return JSON.stringify(
    {
      app: FILE_APP,
      version: 1,
      warning: 'Contains private keys that control the boosts sent to commitAddress. Keep it private until the inscription is revealed.',
      network: s.network,
      createdAt: new Date(s.createdAt * 1000).toISOString(),
      commitAddress: s.commitAddress,
      commitAmount: s.estimate.commitAmount,
      revealKey: hex.encode(s.revealKey),
      recoveryKey: hex.encode(s.recoveryKey),
      leafScript: hex.encode(s.leafScript),
      destination: s.outputs.destination,
      change: s.outputs.change ?? null,
      postage: s.outputs.postage,
      feeRate: s.feeRate,
      estimate: s.estimate,
      summary: s.summary,
    },
    null,
    2,
  );
}

export function loadRecoveryFile(text: string, chain: ChainName): Session {
  let j: Record<string, any>;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('That file is not a recovery file (not JSON).');
  }
  if (j.app !== FILE_APP || j.version !== 1) throw new Error('That file is not a recovery file from this tool.');
  if (j.network !== chain) throw new Error(`The file is for ${j.network}, but this explorer is on ${chain}.`);
  const net = NETWORKS[chain as ChainName];
  if (!net) throw new Error(`Inscribing here is not available on ${chain}.`);
  const revealKey = hex.decode(String(j.revealKey));
  const recoveryKey = hex.decode(String(j.recoveryKey));
  const leafScript = hex.decode(String(j.leafScript));
  const payment = commitFromLeaf(leafScript, pubSchnorr(recoveryKey), net);
  if (payment.address !== j.commitAddress) throw new Error('The keys in the file do not match its commit address. The file is damaged.');
  return {
    network: chain,
    net,
    revealKey,
    recoveryKey,
    leafScript,
    commitAddress: payment.address!,
    outputs: { destination: String(j.destination), postage: Number(j.postage), change: j.change ?? null },
    feeRate: Number(j.feeRate),
    estimate: j.estimate as Estimate,
    summary: j.summary,
    createdAt: Math.floor(Date.parse(j.createdAt) / 1000) || 0,
  };
}

export interface Utxo {
  txid: string;
  vout: number;
  value: number;
  confirmations: number;
}

export interface Built {
  hex: string;
  txid: string;
  fee: number;
  vsize: number;
  outputs: { address: string; amount: number }[];
  inscriptionId: string;
}

/**
 * The reveal: spends the commit output through the script path. The inscription
 * goes to the destination with the postage; anything beyond postage and fee goes
 * to the change address as a second output when it is worth keeping, otherwise
 * it stays with the postage.
 */
export function buildReveal(s: Session, utxo: Utxo, feeRate = s.feeRate): Built {
  const payment = commitFromLeaf(s.leafScript, pubSchnorr(s.recoveryKey), s.net);
  const make = (outs: { address: string; amount: number }[]) => {
    const tx = revealTx(payment, utxo, outs, s.net);
    tx.sign(s.revealKey, undefined, new Uint8Array(32));
    tx.finalize();
    return tx;
  };
  const postage = s.outputs.postage;
  // Size with and without a change output (signatures are always 64 bytes with SIGHASH_DEFAULT).
  const one = make([{ address: s.outputs.destination, amount: 1 }]);
  const feeOne = Math.ceil(one.vsize * feeRate);
  if (utxo.value < postage + feeOne) {
    throw new Error(`The commit output holds ${utxo.value.toLocaleString()} boosts, short of ${(postage + feeOne).toLocaleString()} (postage ${postage.toLocaleString()} + fee ${feeOne.toLocaleString()}). Lower the fee rate, or sweep it back.`);
  }
  // A change output only when the extra is worth more than the output costs.
  let change = 0;
  if (utxo.value - postage - feeOne > 1_000) {
    const two = make([{ address: s.outputs.destination, amount: postage }, { address: s.outputs.change || s.outputs.destination, amount: 1 }]);
    change = utxo.value - postage - Math.ceil(two.vsize * feeRate);
  }
  const outs = change >= 1_000
    ? [{ address: s.outputs.destination, amount: postage }, { address: s.outputs.change || s.outputs.destination, amount: change }]
    : [{ address: s.outputs.destination, amount: utxo.value - feeOne }];
  const tx = make(outs);
  const fee = utxo.value - outs.reduce((a, o) => a + o.amount, 0);
  return { hex: tx.hex, txid: tx.id, fee, vsize: tx.vsize, outputs: outs, inscriptionId: `${tx.id}i0` };
}

/** Sweeps the commit output back by key path (no inscription is revealed). */
export function buildSweep(s: Session, utxo: Utxo, to: string, feeRate: number): Built {
  const payment = commitFromLeaf(s.leafScript, pubSchnorr(s.recoveryKey), s.net);
  const make = (amount: number) => {
    const tx = new btc.Transaction({ customScripts: [OutOrdinalReveal] });
    tx.addInput({ txid: utxo.txid, index: utxo.vout, witnessUtxo: { script: payment.script, amount: BigInt(utxo.value) }, tapInternalKey: payment.tapInternalKey, tapMerkleRoot: payment.tapMerkleRoot });
    tx.addOutputAddress(to, BigInt(amount), s.net);
    tx.sign(s.recoveryKey, undefined, new Uint8Array(32));
    tx.finalize();
    return tx;
  };
  const probe = make(Math.max(utxo.value - 1000, MIN_POSTAGE));
  const fee = Math.ceil(probe.vsize * feeRate);
  if (utxo.value - fee < MIN_POSTAGE) throw new Error('The commit output is too small to sweep at this fee rate.');
  const tx = make(utxo.value - fee);
  return { hex: tx.hex, txid: tx.id, fee, vsize: tx.vsize, outputs: [{ address: to, amount: utxo.value - fee }], inscriptionId: '' };
}

// ---- Content helpers ----

export const utf8 = (s: string) => new TextEncoder().encode(s);

export function bytesToBase64(b: Uint8Array): string {
  return base64.encode(b);
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A small self-contained HTML page from event-style metadata (like the Google News RSS inscriptions). */
export function eventsToHtml(meta: { title?: string; date?: string; timezone?: string; notes?: string; events?: { title?: string; category?: string; location?: string; summary?: string }[] }): string {
  const events = (meta.events ?? []).map((e) => `
  <article>
    <p class="meta">${[e.category, e.location].filter(Boolean).map(esc).join(' · ')}</p>
    <h2>${esc(e.title)}</h2>
    <p>${esc(e.summary)}</p>
  </article>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(meta.title)}${meta.date ? ` – ${esc(meta.date)}` : ''}</title>
<style>
  body { margin: 0; font: 16px/1.5 system-ui, sans-serif; background: #060d20; color: #e9eefc; }
  main { max-width: 760px; margin: 0 auto; padding: 28px 20px; }
  h1 { margin: 0 0 4px; font-size: 28px; }
  .date { color: #93a3cd; margin: 0 0 24px; }
  article { border-top: 1px solid #1c2f63; padding: 16px 0; }
  article h2 { font-size: 19px; margin: 4px 0 6px; }
  .meta { color: #ff3a50; font-size: 13px; font-weight: 700; margin: 0; text-transform: uppercase; letter-spacing: .04em; }
  footer { color: #6475a3; font-size: 13px; border-top: 1px solid #1c2f63; padding-top: 14px; }
</style>
</head>
<body>
<main>
  <h1>${esc(meta.title)}</h1>
  <p class="date">${esc(meta.date)}${meta.timezone ? ` (${esc(meta.timezone)})` : ''}</p>${events}
  ${meta.notes ? `<footer>${esc(meta.notes)}</footer>` : ''}
</main>
</body>
</html>
`;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function longDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
