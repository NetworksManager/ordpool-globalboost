/**
 * Non-custodial marketplace: the transaction logic, with no database or node.
 *
 * A listing is a partially signed transaction (PSBT) from the seller with one
 * input, the output that holds the inscription, and one output, the payment to
 * the seller. The seller signs it with SINGLE|ANYONECANPAY, which means "this
 * output may be spent by any transaction that pays me this amount at this
 * address". The explorer stores that signed offer; it never holds a key or a
 * coin.
 *
 * A buyer completes the offer into this transaction:
 *
 *   inputs                         outputs
 *   0  buyer coin (lining up)      0  both lining-up coins, back to the buyer
 *   1  buyer coin (lining up)      1  the inscription, to the buyer
 *   2  seller's inscription        2  the price, to the seller
 *   3+ buyer coins (payment)       3  change, to the buyer
 *
 * Boosts flow from inputs to outputs in order, so the two lining-up coins fill
 * output 0 exactly and the seller's output lands whole in output 1: the
 * inscription keeps its position. The seller's signature covers input 2 and
 * output 2 only, which is why the buyer can add the rest.
 */
import * as btc from '@scure/btc-signer';
import { base64, hex } from '@scure/base';
import { schnorr } from '@noble/curves/secp256k1.js';
import type { ChainName } from './chain.js';

export const SIGHASH_SINGLE_ANYONECANPAY = 0x83;
/** Smallest output the network relays. */
export const DUST = 546;
const MAX_MONEY = 24_000_000n * 100_000_000n;
const SEQUENCE_FINAL = 0xffffffff;

export interface MarketNetwork { bech32: string; pubKeyHash: number; scriptHash: number; wif: number }

/** GlobalBoost address parameters (src/kernel/chainparams.cpp in GlobalBoost-Y), as in the inscribe tool. */
export const MARKET_NETWORKS: Partial<Record<ChainName, MarketNetwork>> = {
  main: { bech32: 'gb', pubKeyHash: 77, scriptHash: 139, wif: 128 },
  regtest: { bech32: 'gbrt', pubKeyHash: 111, scriptHash: 196, wif: 239 },
};

/** A problem with what the user sent; the message is shown to them. */
export class MarketError extends Error {}

export function addressScript(address: string, net: MarketNetwork): Uint8Array {
  try {
    return btc.OutScript.encode(btc.Address(net).decode(address.trim()));
  } catch {
    throw new MarketError(`"${address}" is not a valid GlobalBoost address`);
  }
}

export function scriptAddress(script: Uint8Array, net: MarketNetwork): string | null {
  try {
    return btc.Address(net).encode(btc.OutScript.decode(script));
  } catch {
    return null;
  }
}

const isTaproot = (script: Uint8Array) => script.length === 34 && script[0] === 0x51 && script[1] === 0x20;
const isP2wpkh = (script: Uint8Array) => script.length === 22 && script[0] === 0x00 && script[1] === 0x14;
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export interface Outpoint { txid: string; vout: number; value: number; scriptHex: string }

function parsePsbt(text: string): btc.Transaction {
  const clean = text.replace(/\s+/g, '');
  if (!clean || clean.length > 400_000) throw new MarketError('Paste the PSBT as base64 text');
  try {
    return btc.Transaction.fromPSBT(base64.decode(clean), { allowUnknownOutputs: true, allowLegacyWitnessUtxo: true });
  } catch {
    throw new MarketError('That is not a PSBT. Paste the base64 text your wallet gave back.');
  }
}

/** The unsigned offer for the seller's wallet to sign. */
export function buildListingPsbt(o: { outpoint: Outpoint; payout: string; price: number; net: MarketNetwork }): string {
  const script = hex.decode(o.outpoint.scriptHex);
  if (!isTaproot(script)) throw new MarketError('The inscription has to sit on a Taproot (gb1p…) output to be listed');
  checkPrice(o.price);
  const tx = new btc.Transaction({ version: 2, lockTime: 0 });
  tx.addInput({
    txid: o.outpoint.txid,
    index: o.outpoint.vout,
    sequence: SEQUENCE_FINAL,
    witnessUtxo: { script, amount: BigInt(o.outpoint.value) },
    // Wallets refuse to sign with another type than the one recorded here.
    sighashType: SIGHASH_SINGLE_ANYONECANPAY,
  });
  tx.addOutput({ script: addressScript(o.payout, o.net), amount: BigInt(o.price) });
  return base64.encode(tx.toPSBT());
}

function checkPrice(price: number) {
  if (!Number.isSafeInteger(price) || price < DUST) throw new MarketError(`The price must be a whole number of boosts, at least ${DUST}`);
  if (BigInt(price) > MAX_MONEY) throw new MarketError('The price is more than all the BSTY there will ever be');
}

export interface VerifiedListing {
  payout: string;
  price: number;
  /** The seller's signature, 64 bytes plus the signature type. */
  signature: Uint8Array;
  sequence: number;
}

/**
 * Checks a signed offer against the output the explorer knows holds the
 * inscription: same output, same amount, Taproot, one payment output, and a
 * valid SINGLE|ANYONECANPAY signature by the key that owns the output.
 */
export function verifyListingPsbt(psbt: string, expected: Outpoint, net: MarketNetwork): VerifiedListing {
  const tx = parsePsbt(psbt);
  if (tx.inputsLength !== 1 || tx.outputsLength !== 1) throw new MarketError('A listing has exactly one input (the inscription) and one output (your payment)');
  if (tx.version !== 2 || tx.lockTime !== 0) throw new MarketError('The listing was changed: version and lock time must stay as prepared');
  const input = tx.getInput(0);
  if (!input.txid || hex.encode(input.txid) !== expected.txid || input.index !== expected.vout) {
    throw new MarketError('The signed listing spends a different output than the one that holds this inscription');
  }
  const script = hex.decode(expected.scriptHex);
  if (!isTaproot(script)) throw new MarketError('The inscription has to sit on a Taproot (gb1p…) output to be listed');
  const utxo = input.witnessUtxo;
  if (!utxo || utxo.amount !== BigInt(expected.value) || !same(utxo.script, script)) {
    throw new MarketError('The signed listing does not describe the inscription output correctly');
  }
  const out = tx.getOutput(0);
  if (!out.script || out.amount === undefined) throw new MarketError('The listing has no payment output');
  const payout = scriptAddress(out.script, net);
  if (!payout) throw new MarketError('The payment output is not a standard GlobalBoost address');
  if (out.amount > MAX_MONEY) throw new MarketError('The price is more than all the BSTY there will ever be');
  const price = Number(out.amount);
  checkPrice(price);

  // The wallet may leave the signature as a partial signature or already finalised.
  const signature = input.tapKeySig ?? (input.finalScriptWitness?.length === 1 ? input.finalScriptWitness[0] : undefined);
  if (!signature) throw new MarketError('The listing is not signed yet. Sign it in your wallet with SINGLE|ANYONECANPAY and paste the result.');
  if (signature.length !== 65 || signature[64] !== SIGHASH_SINGLE_ANYONECANPAY) {
    throw new MarketError('The listing was signed with the wrong signature type. It must be SINGLE|ANYONECANPAY, so that a buyer can add the payment.');
  }
  const sequence = input.sequence ?? SEQUENCE_FINAL;
  const digest = tx.preimageWitnessV1(0, [script], SIGHASH_SINGLE_ANYONECANPAY, [utxo.amount]);
  let valid = false;
  try {
    valid = schnorr.verify(signature.subarray(0, 64), digest, script.subarray(2));
  } catch {
    valid = false;
  }
  if (!valid) throw new MarketError('The signature does not belong to the key that owns this inscription');
  return { payout, price, signature, sequence };
}

// ---- buying ----

export interface Coin extends Outpoint {
  /** witness_v1_taproot or witness_v0_keyhash. */
  type: string;
}

/** Virtual size of spending one coin of the buyer. */
function inputVsize(c: Coin): number {
  const script = hex.decode(c.scriptHex);
  if (isTaproot(script)) return 57.5;
  if (isP2wpkh(script)) return 68;
  throw new MarketError('Pay from a gb1… address (SegWit or Taproot). Legacy addresses cannot fund a purchase yet.');
}
const outputVsize = (script: Uint8Array) => 8 + 1 + script.length;
/** The seller's input: Taproot key path with a 65-byte signature. */
const SELLER_INPUT_VSIZE = 57.75;
const TX_OVERHEAD = 10.5;

export interface PurchasePlan {
  pads: [Coin, Coin];
  payments: Coin[];
  fee: number;
  vsize: number;
  /** 0 when the leftover is too small for an output of its own (it goes to the fee). */
  change: number;
  padReturn: number;
}

/**
 * Picks the buyer's coins: the two smallest line the inscription up and come
 * straight back, and the largest of the rest pay the price and the fee.
 */
export function planPurchase(o: { coins: Coin[]; price: number; feeRate: number; payoutScript: Uint8Array; receiveScript: Uint8Array; changeScript: Uint8Array }): PurchasePlan {
  if (!(o.feeRate >= 1 && o.feeRate <= 10_000)) throw new MarketError('The fee rate must be between 1 and 10,000 boost/vB');
  const usable = o.coins.filter((c) => c.value >= DUST).sort((a, b) => a.value - b.value);
  const short = 'The paying address needs three separate coins (unspent outputs) without inscriptions: two to line the inscription up, which come straight back, and one or more to pay. Send yourself two small amounts first, for example 0.0001 BSTY each, wait for a confirmation, and try again.';
  if (usable.length < 3) throw new MarketError(short);
  const pads: [Coin, Coin] = [usable[0], usable[1]];
  const rest = usable.slice(2).sort((a, b) => b.value - a.value);
  const fixed = TX_OVERHEAD + inputVsize(pads[0]) + inputVsize(pads[1]) + SELLER_INPUT_VSIZE
    + outputVsize(o.changeScript) + outputVsize(o.receiveScript) + outputVsize(o.payoutScript);
  const payments: Coin[] = [];
  let paid = 0;
  let inputs = 0;
  for (const c of rest) {
    payments.push(c);
    paid += c.value;
    inputs += inputVsize(c);
    const withChange = Math.ceil((fixed + inputs + outputVsize(o.changeScript)) * o.feeRate);
    const noChange = Math.ceil((fixed + inputs) * o.feeRate);
    const left = paid - o.price - withChange;
    if (left >= DUST) {
      return { pads, payments, fee: withChange, vsize: Math.ceil(fixed + inputs + outputVsize(o.changeScript)), change: left, padReturn: pads[0].value + pads[1].value };
    }
    if (paid - o.price - noChange >= 0) {
      return { pads, payments, fee: paid - o.price, vsize: Math.ceil(fixed + inputs), change: 0, padReturn: pads[0].value + pads[1].value };
    }
  }
  const need = o.price + Math.ceil((fixed + inputs + inputVsize(pads[0])) * o.feeRate);
  throw new MarketError(`Not enough to pay: the price and fee come to about ${need.toLocaleString('en-US')} boosts, and the coins that can pay hold ${paid.toLocaleString('en-US')} (the two smallest coins are used to line the inscription up and come back).`);
}

export interface PurchaseOutputs {
  padReturn: { address: string; value: number };
  inscription: { address: string; value: number };
  seller: { address: string; value: number };
  change: { address: string; value: number } | null;
}

/** The transaction for the buyer's wallet to sign. The seller's input is already final. */
export function buildPurchasePsbt(o: {
  listingPsbt: string;
  outpoint: Outpoint;
  coins: Coin[];
  payFrom: string;
  receive: string;
  feeRate: number;
  net: MarketNetwork;
}): { psbt: string; plan: PurchasePlan; outputs: PurchaseOutputs; price: number } {
  const listing = verifyListingPsbt(o.listingPsbt, o.outpoint, o.net);
  const sellerScript = hex.decode(o.outpoint.scriptHex);
  const changeScript = addressScript(o.payFrom, o.net);
  const receiveScript = addressScript(o.receive, o.net);
  const payoutScript = addressScript(listing.payout, o.net);
  const plan = planPurchase({ coins: o.coins, price: listing.price, feeRate: o.feeRate, payoutScript, receiveScript, changeScript });

  const tx = new btc.Transaction({ version: 2, lockTime: 0 });
  // The seller's input is already signed; the library is told that adding around it is intended.
  const addCoin = (c: Coin) => tx.addInput({ txid: c.txid, index: c.vout, sequence: SEQUENCE_FINAL, witnessUtxo: { script: hex.decode(c.scriptHex), amount: BigInt(c.value) } }, true);
  plan.pads.forEach(addCoin);
  tx.addInput({
    txid: o.outpoint.txid,
    index: o.outpoint.vout,
    sequence: listing.sequence,
    witnessUtxo: { script: sellerScript, amount: BigInt(o.outpoint.value) },
    finalScriptWitness: [listing.signature],
  }, true);
  plan.payments.forEach(addCoin);

  tx.addOutput({ script: changeScript, amount: BigInt(plan.padReturn) }, true);
  tx.addOutput({ script: receiveScript, amount: BigInt(o.outpoint.value) }, true);
  tx.addOutput({ script: payoutScript, amount: BigInt(listing.price) }, true);
  if (plan.change > 0) tx.addOutput({ script: changeScript, amount: BigInt(plan.change) }, true);

  return {
    psbt: base64.encode(tx.toPSBT()),
    plan,
    price: listing.price,
    outputs: {
      padReturn: { address: o.payFrom, value: plan.padReturn },
      inscription: { address: o.receive, value: o.outpoint.value },
      seller: { address: listing.payout, value: listing.price },
      change: plan.change > 0 ? { address: o.payFrom, value: plan.change } : null,
    },
  };
}

/** A signed PSBT (base64) or a raw transaction (hex) as the hex to broadcast. */
export function signedTransactionHex(text: string): string {
  const clean = text.replace(/\s+/g, '');
  if (/^[0-9a-fA-F]+$/.test(clean) && clean.length % 2 === 0) return clean.toLowerCase();
  const tx = parsePsbt(clean);
  try {
    for (let i = 0; i < tx.inputsLength; i++) {
      const input = tx.getInput(i);
      if (!input.finalScriptWitness && !input.finalScriptSig) tx.finalizeIdx(i);
    }
    return hex.encode(tx.extract());
  } catch {
    throw new MarketError('The transaction is not fully signed yet. Sign it in your wallet and paste what the wallet gives back.');
  }
}
