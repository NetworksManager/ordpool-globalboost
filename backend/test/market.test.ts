import { describe, it, expect } from 'vitest';
import * as btc from '@scure/btc-signer';
import { base64, hex } from '@scure/base';
import { schnorr } from '@noble/curves/secp256k1.js';
import { pubECDSA, pubSchnorr } from '@scure/btc-signer/utils.js';
import {
  MARKET_NETWORKS, MarketError, SIGHASH_SINGLE_ANYONECANPAY, addressScript, buildListingPsbt, buildPurchasePsbt,
  planPurchase, scriptAddress, signedTransactionHex, verifyListingPsbt, type Coin, type Outpoint,
} from '../src/lib/market.js';

const net = MARKET_NETWORKS.regtest!;
const key = (n: number) => new Uint8Array(32).fill(n);
const seller = key(1);
const buyer = key(2);
const stranger = key(3);
const p2tr = (k: Uint8Array) => btc.p2tr(pubSchnorr(k), undefined, net);
const p2wpkh = (k: Uint8Array) => btc.p2wpkh(pubECDSA(k), net);
const txid = (n: number) => n.toString(16).padStart(2, '0').repeat(32);

const inscriptionOutput: Outpoint = { txid: txid(0xaa), vout: 0, value: 10_000, scriptHex: hex.encode(p2tr(seller).script) };
const payout = p2wpkh(seller).address!;

/** What the seller's wallet does: sign the single input with SINGLE|ANYONECANPAY. */
function sellerSigns(psbt: string, signer = seller, finalize = false): string {
  const tx = btc.Transaction.fromPSBT(base64.decode(psbt));
  // A wallet knows its own key; the PSBT from the explorer only names the output.
  tx.updateInput(0, { tapInternalKey: pubSchnorr(signer) });
  tx.signIdx(signer, 0, [btc.SigHash.SINGLE_ANYONECANPAY]);
  // Some wallets hand the signature back already finalised (as the input's witness).
  if (finalize) tx.updateInput(0, { finalScriptWitness: [tx.getInput(0).tapKeySig!], tapKeySig: undefined }, true);
  return base64.encode(tx.toPSBT());
}

function listing(price = 250_000) {
  return sellerSigns(buildListingPsbt({ outpoint: inscriptionOutput, payout, price, net }));
}

const coin = (n: number, value: number, k = buyer, taproot = true): Coin => ({
  txid: txid(n), vout: 1, value, type: taproot ? 'witness_v1_taproot' : 'witness_v0_keyhash',
  scriptHex: hex.encode((taproot ? p2tr(k) : p2wpkh(k)).script),
});

describe('market: listing', () => {
  it('builds an offer with one input and one output, to be signed SINGLE|ANYONECANPAY', () => {
    const tx = btc.Transaction.fromPSBT(base64.decode(buildListingPsbt({ outpoint: inscriptionOutput, payout, price: 250_000, net })));
    expect(tx.inputsLength).toBe(1);
    expect(tx.outputsLength).toBe(1);
    expect(tx.getInput(0).sighashType).toBe(SIGHASH_SINGLE_ANYONECANPAY);
    expect(hex.encode(tx.getInput(0).txid!)).toBe(inscriptionOutput.txid);
    expect(tx.getOutput(0).amount).toBe(250_000n);
    expect(scriptAddress(tx.getOutput(0).script!, net)).toBe(payout);
  });

  it('accepts a correctly signed offer, partial or finalised', () => {
    const v = verifyListingPsbt(listing(), inscriptionOutput, net);
    expect(v).toMatchObject({ payout, price: 250_000 });
    expect(v.signature.length).toBe(65);
    const final = sellerSigns(buildListingPsbt({ outpoint: inscriptionOutput, payout, price: 250_000, net }), seller, true);
    expect(verifyListingPsbt(final, inscriptionOutput, net).price).toBe(250_000);
  });

  it('refuses an unsigned offer, a stranger\'s signature and the wrong signature type', () => {
    const unsigned = buildListingPsbt({ outpoint: inscriptionOutput, payout, price: 250_000, net });
    expect(() => verifyListingPsbt(unsigned, inscriptionOutput, net)).toThrow(/not signed yet/);
    // Signed by a key that does not own the output: forge the field by hand.
    const tx = btc.Transaction.fromPSBT(base64.decode(unsigned));
    const digest = tx.preimageWitnessV1(0, [hex.decode(inscriptionOutput.scriptHex)], SIGHASH_SINGLE_ANYONECANPAY, [10_000n]);
    const forged = new Uint8Array([...schnorr.sign(digest, stranger), SIGHASH_SINGLE_ANYONECANPAY]);
    tx.updateInput(0, { tapKeySig: forged }, true);
    expect(() => verifyListingPsbt(base64.encode(tx.toPSBT()), inscriptionOutput, net)).toThrow(/does not belong to the key/);
    // Signed for the whole transaction (SIGHASH_ALL): a buyer could not add the payment.
    const all = btc.Transaction.fromPSBT(base64.decode(unsigned));
    all.updateInput(0, { sighashType: btc.SigHash.ALL, tapInternalKey: pubSchnorr(seller) }, true);
    all.signIdx(seller, 0, [btc.SigHash.ALL]);
    expect(() => verifyListingPsbt(base64.encode(all.toPSBT()), inscriptionOutput, net)).toThrow(/wrong signature type/);
  });

  it('refuses an offer whose price or payment address was changed after signing', () => {
    const signed = btc.Transaction.fromPSBT(base64.decode(listing(250_000)));
    const cheaper = new btc.Transaction({ version: 2, lockTime: 0 });
    cheaper.addInput({ ...signed.getInput(0) }, true);
    cheaper.addOutput({ script: signed.getOutput(0).script!, amount: 1_000n }, true);
    expect(() => verifyListingPsbt(base64.encode(cheaper.toPSBT()), inscriptionOutput, net)).toThrow(/does not belong to the key/);
    const redirected = new btc.Transaction({ version: 2, lockTime: 0 });
    redirected.addInput({ ...signed.getInput(0) }, true);
    redirected.addOutput({ script: p2wpkh(stranger).script, amount: 250_000n }, true);
    expect(() => verifyListingPsbt(base64.encode(redirected.toPSBT()), inscriptionOutput, net)).toThrow(/does not belong to the key/);
  });

  it('refuses an offer for another output, a wrong amount and a non-Taproot output', () => {
    const signed = listing();
    expect(() => verifyListingPsbt(signed, { ...inscriptionOutput, vout: 1 }, net)).toThrow(/different output/);
    expect(() => verifyListingPsbt(signed, { ...inscriptionOutput, txid: txid(0xbb) }, net)).toThrow(/different output/);
    expect(() => verifyListingPsbt(signed, { ...inscriptionOutput, value: 9_999 }, net)).toThrow(/does not describe/);
    expect(() => buildListingPsbt({ outpoint: { ...inscriptionOutput, scriptHex: hex.encode(p2wpkh(seller).script) }, payout, price: 250_000, net })).toThrow(/Taproot/);
  });

  it('refuses bad prices, addresses and text that is not a PSBT', () => {
    const make = (price: number, to = payout) => () => buildListingPsbt({ outpoint: inscriptionOutput, payout: to, price, net });
    expect(make(545)).toThrow(/at least 546/);
    expect(make(1.5)).toThrow(/whole number/);
    expect(make(Number.MAX_SAFE_INTEGER)).toThrow(/more than all/);
    expect(make(1000, 'gb1qnotanaddress')).toThrow(/not a valid GlobalBoost address/);
    // A mainnet address on regtest is not valid here.
    expect(make(1000, btc.p2wpkh(pubECDSA(seller), MARKET_NETWORKS.main!).address!)).toThrow(MarketError);
    expect(() => verifyListingPsbt('hello', inscriptionOutput, net)).toThrow(/not a PSBT/);
    expect(() => verifyListingPsbt('', inscriptionOutput, net)).toThrow(/base64/);
  });
});

describe('market: purchase', () => {
  const coins = [coin(1, 5_000_000), coin(2, 700), coin(3, 900, buyer, false), coin(4, 60_000), coin(5, 300)];
  const payFrom = p2tr(buyer).address!;
  const receive = p2tr(buyer).address!;

  it('lines the inscription up: two small coins in, their exact sum out, then the inscription output', () => {
    const { psbt, plan, outputs, price } = buildPurchasePsbt({ listingPsbt: listing(250_000), outpoint: inscriptionOutput, coins, payFrom, receive, feeRate: 2, net });
    expect(price).toBe(250_000);
    // The 300-boost coin is below the dust limit and is left alone.
    expect(plan.pads.map((c) => c.value)).toEqual([700, 900]);
    expect(plan.payments.map((c) => c.value)).toEqual([5_000_000]);
    const tx = btc.Transaction.fromPSBT(base64.decode(psbt));
    expect(tx.inputsLength).toBe(4);
    expect(hex.encode(tx.getInput(2).txid!)).toBe(inscriptionOutput.txid);
    expect(tx.outputsLength).toBe(4);
    // Boosts flow in order: inputs 0 and 1 fill output 0 exactly, so the seller's output lands whole in output 1.
    expect(tx.getOutput(0).amount).toBe(BigInt(700 + 900));
    expect(tx.getOutput(1).amount).toBe(BigInt(inscriptionOutput.value));
    expect(scriptAddress(tx.getOutput(1).script!, net)).toBe(receive);
    // The seller is paid at the same position as their input, which is what their signature covers.
    expect(tx.getOutput(2).amount).toBe(250_000n);
    expect(scriptAddress(tx.getOutput(2).script!, net)).toBe(payout);
    expect(outputs.change).toEqual({ address: payFrom, value: plan.change });
    // Nothing is created or lost: inputs = outputs + fee.
    const inTotal = 700 + 900 + inscriptionOutput.value + 5_000_000;
    const outTotal = [0, 1, 2, 3].reduce((n, i) => n + Number(tx.getOutput(i).amount), 0);
    expect(inTotal - outTotal).toBe(plan.fee);
    // 2 boost/vB on the estimated size (the size is rounded up for display).
    expect(plan.fee).toBeLessThanOrEqual(plan.vsize * 2);
    expect(plan.fee).toBeGreaterThan((plan.vsize - 1) * 2);
  });

  it('gives a transaction that is valid once the buyer signs, with the seller\'s signature intact', () => {
    const { psbt, plan } = buildPurchasePsbt({ listingPsbt: listing(250_000), outpoint: inscriptionOutput, coins, payFrom, receive, feeRate: 3, net });
    const tx = btc.Transaction.fromPSBT(base64.decode(psbt));
    // The buyer's wallet signs its own inputs (0, 1 and 3); the seller's input is already final.
    // Input 1 is a SegWit (gb1q) coin, the others are Taproot.
    for (const i of [0, 1, 3]) {
      if (i !== 1) tx.updateInput(i, { tapInternalKey: pubSchnorr(buyer) });
      tx.signIdx(buyer, i);
    }
    const raw = signedTransactionHex(base64.encode(tx.toPSBT()));
    const final = btc.Transaction.fromRaw(hex.decode(raw), { allowUnknownOutputs: true });
    expect(final.inputsLength).toBe(4);
    // The seller's signature still verifies in the finished transaction, at input 2 with output 2.
    const witness = final.getInput(2).finalScriptWitness!;
    expect(witness.length).toBe(1);
    const scripts = [plan.pads[0], plan.pads[1], inscriptionOutput, plan.payments[0]].map((c) => hex.decode(c.scriptHex));
    const amounts = [plan.pads[0], plan.pads[1], inscriptionOutput, plan.payments[0]].map((c) => BigInt(c.value));
    const digest = final.preimageWitnessV1(2, scripts, SIGHASH_SINGLE_ANYONECANPAY, amounts);
    expect(schnorr.verify(witness[0].subarray(0, 64), digest, hex.decode(inscriptionOutput.scriptHex).subarray(2))).toBe(true);
    // The real size is within a few bytes of the estimate the fee was based on.
    expect(Math.abs(final.vsize - plan.vsize)).toBeLessThanOrEqual(3);
    // A raw transaction passes through unchanged; an unsigned PSBT is refused.
    expect(signedTransactionHex(raw.toUpperCase())).toBe(raw);
    expect(() => signedTransactionHex(psbt)).toThrow(/not fully signed/);
  });

  it('adds the leftover to the fee when it is too small for a change output', () => {
    const tight = [coin(1, 700), coin(2, 900), coin(3, 250_000 + 500)];
    const { plan, outputs } = buildPurchasePsbt({ listingPsbt: listing(250_000), outpoint: inscriptionOutput, coins: tight, payFrom, receive, feeRate: 1, net });
    expect(plan.change).toBe(0);
    expect(outputs.change).toBeNull();
    expect(plan.fee).toBe(500);
  });

  it('explains what is missing', () => {
    const base = { price: 250_000, feeRate: 2, payoutScript: addressScript(payout, net), receiveScript: addressScript(receive, net), changeScript: addressScript(payFrom, net) };
    expect(() => planPurchase({ ...base, coins: [coin(1, 5_000_000), coin(2, 700)] })).toThrow(/three separate coins/);
    expect(() => planPurchase({ ...base, coins: [coin(1, 700), coin(2, 900), coin(3, 100_000)] })).toThrow(/Not enough to pay/);
    expect(() => planPurchase({ ...base, feeRate: 0, coins })).toThrow(/fee rate/);
    const legacy: Coin = { txid: txid(9), vout: 0, value: 1_000_000, type: 'pubkeyhash', scriptHex: hex.encode(btc.p2pkh(pubECDSA(buyer), net).script) };
    expect(() => planPurchase({ ...base, coins: [coin(1, 700), coin(2, 900), legacy] })).toThrow(/gb1… address/);
  });

  it('will not build a purchase from a tampered listing', () => {
    expect(() => buildPurchasePsbt({ listingPsbt: listing(), outpoint: { ...inscriptionOutput, vout: 5 }, coins, payFrom, receive, feeRate: 2, net })).toThrow(/different output/);
  });
});
