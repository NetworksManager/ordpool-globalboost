// News feed test data for a GlobalBoost regtest node: the Dec 14 2026 "Today's Major Events"
// inscription with its exact metadata (cursed on ord-globalboost), a second day, two envelopes in
// one input, a child, a delegate, a reinscription, OP_RETURN messages, and an unconfirmed news
// inscription and message for the live feed.
//
//   RPC_URL=http://127.0.0.1:18443 RPC_USER=... RPC_PASSWORD=... WALLET=miner node news.mjs all
//
// Steps can also run one at a time: setup, basic, family, pending, mine [n].
// Run the explorer with ORD_JUBILEE_HEIGHT=100000 to see regtest curses as negative numbers.
import * as btc from '@scure/btc-signer';
import { p2tr_ord_reveal, OutOrdinalReveal } from 'micro-ordinals';
import { hex, utf8 } from '@scure/base';
import { pubSchnorr, randomPrivateKeyBytes } from '@scure/btc-signer/utils.js';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const NET = { bech32: 'gbrt', pubKeyHash: 111, scriptHash: 196, wif: 0xef };
const RPC = process.env.RPC_URL ?? 'http://127.0.0.1:18443';
const AUTH = 'Basic ' + Buffer.from(`${process.env.RPC_USER ?? 'ordpool'}:${process.env.RPC_PASSWORD ?? 'testpass'}`).toString('base64');
const WALLET = process.env.WALLET ?? 'miner';
const STATE = new URL('./news-state.json', import.meta.url);
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { keys: {} };
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2));

async function rpc(method, params = [], wallet = WALLET) {
  const res = await fetch(`${RPC}/wallet/${wallet}`, { method: 'POST', headers: { Authorization: AUTH, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '1.0', id: 1, method, params }) });
  const j = await res.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}
const mine = async (n = 1) => rpc('generatetoaddress', [n, await rpc('getnewaddress', ['', 'bech32m'])]);
const COIN = 100_000_000;

// A key-path Taproot address we control, to receive inscriptions.
function ownKey(name) {
  if (!state.keys[name]) { state.keys[name] = hex.encode(randomPrivateKeyBytes()); save(); }
  const priv = hex.decode(state.keys[name]);
  const pay = btc.p2tr(pubSchnorr(priv), undefined, NET);
  return { priv, pay, address: pay.address };
}

async function fundOutput(address, amount) {
  const txid = await rpc('sendtoaddress', [address, amount / COIN]);
  const tx = await rpc('getrawtransaction', [txid, true]);
  const vout = tx.vout.findIndex((o) => o.scriptPubKey.address === address && Math.round(o.value * COIN) === amount);
  return { txid, vout, amount };
}

/**
 * Commit + reveal for one or more inscriptions in one envelope script.
 * extraInputs: [{ txid, vout, amount, key }] key-path inputs added after the commit (a parent).
 * outputs: [{ address, amount }]; the inscription lands on the first.
 */
async function inscribe({ inscriptions, outputs, extraInputs = [], feeRate = 2, commitVia = null }) {
  const priv = randomPrivateKeyBytes();
  const pub = pubSchnorr(priv);
  // The internal key must differ from the reveal key, or the signer spends by key path and reveals nothing.
  const recovery = pubSchnorr(randomPrivateKeyBytes());
  const commit = btc.p2tr(recovery, p2tr_ord_reveal(pub, inscriptions), NET, false, [OutOrdinalReveal]);
  const build = (commitAmount) => {
    const tx = new btc.Transaction({ customScripts: [OutOrdinalReveal] });
    tx.addInput({ ...commit, txid: '00'.repeat(32), index: 0, witnessUtxo: { script: commit.script, amount: BigInt(commitAmount) } });
    for (const x of extraInputs) tx.addInput({ txid: x.txid, index: x.vout, witnessUtxo: { script: x.key.pay.script, amount: BigInt(x.amount) }, tapInternalKey: x.key.pay.tapInternalKey });
    for (const o of outputs) tx.addOutputAddress(o.address, BigInt(o.amount), NET);
    return tx;
  };
  // Size estimate with a dummy signature.
  const dummy = build(10_000_000);
  dummy.sign(priv, undefined, new Uint8Array(32));
  for (let i = 1; i <= extraInputs.length; i++) dummy.signIdx(extraInputs[i - 1].key.priv, i);
  dummy.finalize();
  const vsize = dummy.vsize;
  const fee = Math.ceil(vsize * feeRate);
  const outTotal = outputs.reduce((a, o) => a + o.amount, 0) - extraInputs.reduce((a, x) => a + x.amount, 0);
  const commitAmount = outTotal + fee;
  const funded = commitVia ? await commitVia(commit.address, commitAmount) : await fundOutput(commit.address, commitAmount);
  const tx = new btc.Transaction({ customScripts: [OutOrdinalReveal] });
  tx.addInput({ ...commit, txid: funded.txid, index: funded.vout, witnessUtxo: { script: commit.script, amount: BigInt(commitAmount) } });
  for (const x of extraInputs) tx.addInput({ txid: x.txid, index: x.vout, witnessUtxo: { script: x.key.pay.script, amount: BigInt(x.amount) }, tapInternalKey: x.key.pay.tapInternalKey });
  for (const o of outputs) tx.addOutputAddress(o.address, BigInt(o.amount), NET);
  tx.sign(priv, undefined, new Uint8Array(32));
  for (let i = 1; i <= extraInputs.length; i++) tx.signIdx(extraInputs[i - 1].key.priv, i);
  tx.finalize();
  const txid = await rpc('sendrawtransaction', [tx.hex]);
  const real = await rpc('getrawtransaction', [txid, true]);
  if (real.vsize !== vsize) throw new Error(`estimated ${vsize} vB, real ${real.vsize} vB`);
  return { txid, commitTxid: funded.txid, vsize, fee };
}

const fixture = JSON.parse(readFileSync(new URL('../../backend/test/fixtures/news-2026-12-14.json', import.meta.url), 'utf8'));
const html = (title) => utf8.decode(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="font-family:sans-serif"><h1>${title}</h1><ul><li>Event one</li><li>Event two</li></ul></body></html>`);
// Exact metadata bytes, split into 520-byte pushes the way ord does it.
const rawMetadata = (bytes) => {
  const out = [];
  for (let i = 0; i < bytes.length; i += 520) out.push([Uint8Array.of(5), bytes.subarray(i, i + 520)]);
  return out;
};
const PNG = hex.decode('89504e470d0a1a0a0000000d49484452000000180000001808020000006f15aaaf0000042e4944415478da0dcca1ce76600080e1ff2054555585bba8aaaaaaaaaada0433c146109e20b00966828d203c416013cc041be13b8cffbd0ee0faa71029c40aa942a65028940a42a152a8155a854e61501815668545412aac0a9bc2a1702adc0a8fc2a7f0f74f2552895552954ca5502955844aa552abb42a9dcaa032aacc2a8b8a545955369543e554b9551e954ffd451a9146ac916a641a8546a921342a8d5aa3d5e834068d5163d65834a4c6aab1691c1aa7c6adf1687cda2fd28974629d5427d329744a1da153e9d43aad4ea733e88c3ab3cea22375569d4de7d039756e9d47e7d37f914164101ba406994161501a0883caa036680d3a83c16034980d160369b01a6c0687c169701b3c069ff18b4c2293d82435c94c0a93d244985426b5496bd2990c26a3c96cb2984893d56433394c4e93dbe431f9cc5f641159c416a9456651589416c2a2b2a82d5a8bce62b0182d668bc5425aac169bc561715adc168fc567fd229bc826b6496d329bc2a6b41136954d6dd3da743683cd6833db2c36d266b5d96c0e9bd3e6b6796c3efb1739440eb143ea9039140ea58370a81c6a87d6a173181c4687d96171900eabc3e670389c0eb7c3e3f039bfc82572895d5297cca570295d844be552bbb42e9dcbe032bacc2e8b8b74595d3697c3e574b95d1e97cffd451e9147ec917a641e8547e9213c2a8fdaa3f5e83c068fd163f6583ca4c7eab1791c1ea7c7edf1787cde2ff2897c629fd427f3297c4a1fe153f9d43ead4fe733f88c3eb3cfe2237d569fcde7f0397d6e9fc7e7f37f5140141007a401594011500688802aa00e6803ba8021600c9803960019b0066c0147c01970073c015ff08b42a29038240dc9428a90324484542175481bd2850c2163c81cb284c89035640b3942ce903be409f9c25f941025c4096942965024940922a14aa813da842e61481813e684254126ac095bc2917026dc094fc297fca29c2827ce4973b29c22a7cc1139554e9dd3e6743943ce9833e72c393267cdd9728e9c33e7ce7972befc170922412c480599a010940221a804b5a015748241300a66c122908255b0090ec129b8058fe013bfa8216a881bd286aca168281b4443d55037b40d5dc3d03036cc0d4b836c581bb686a3e16cb81b9e86aff9453d514fdc93f6643d454fd9237aaa9ebaa7ede97a869eb167ee597a64cfdab3f51c3d67cfddf3f47cfd2f9a8826e28974229b2826ca0931514dd413ed4437314c8c13f3c4322127d6896de2983827ee8967e29b7e912492c4925492490a492911924a524b5a49271924a364962c122959259be4909c925bf2483ef98b76a29d7827ddc9768a9d7247ec543bf54ebbd3ed0c3be3cebcb3ecc89d7567db3976ce9d7be7d9f9f65f74115dc417e94576515c9417e2a2baa82fda8bee62b8182fe68be5425eac17dbc571715edc17cfc577fda297e8257e495fb297e2a57c112fd54bfdd2be742fc3cbf832bf2c2ff2657dd95e8e97f3e57e795ebe97bfff2e553f8e3bf6d6890000000049454e44ae426082');

const scenarios = {
  async setup() {
    await rpc('createwallet', [WALLET], '').catch(() => undefined);
    await rpc('loadwallet', [WALLET], '').catch(() => undefined);
    await mine(110);
    console.log('height', await rpc('getblockcount'));
  },
  async basic() {
    const me = ownKey('me');
    const other = ownKey('other');
    const r = {};
    r.text = await inscribe({ inscriptions: [{ tags: { contentType: 'text/plain;charset=utf-8' }, body: utf8.decode('Hello from GlobalBoost regtest') }], outputs: [{ address: me.address, amount: 10_000 }] });
    await mine();
    r.image = await inscribe({ inscriptions: [{ tags: { contentType: 'image/png', metaprotocol: 'Liberty Lights', metadata: { name: 'Liberty Lights #1', attributes: [{ trait_type: 'Background', value: 'Navy' }], properties: { category: 'Generative Art / Light' } } }, body: PNG }], outputs: [{ address: other.address, amount: 10_000 }] });
    // The Dec 14 2026 news inscription with its exact metadata (1,638 bytes: cursed on ord-globalboost).
    r.news14 = await inscribe({ inscriptions: [{ tags: { contentType: 'text/html;charset=utf-8', metaprotocol: fixture.metaprotocol, unknown: rawMetadata(hex.decode(fixture.metadataHex)) }, body: html("Today's Major Events – December 14, 2026") }], outputs: [{ address: me.address, amount: 10_000 }] });
    await mine();
    // A second day, compact metadata (under 520 bytes: blessed).
    r.news15 = await inscribe({
      inscriptions: [{ tags: { contentType: 'text/html;charset=utf-8', metaprotocol: "Today's Events – December 15, 2026 | GlobalBoost Ordinal", metadata: { date: '2026-12-15', timezone: 'UTC', title: "Today's Major Events", events: [
        { category: 'Politics / Diplomacy', location: 'Brussels, Belgium', summary: 'EU leaders meet on trade.', title: 'EU summit opens' },
        { category: 'Disaster', location: 'Huining County, Gansu Province, China', summary: 'Rescue work continues.', title: 'Gansu recovery' },
      ], notes: 'Test feed item.' } }, body: html("Today's Major Events – December 15, 2026") }],
      outputs: [{ address: me.address, amount: 10_000 }],
    });
    // Two envelopes in one input: the second is cursed (not at offset zero).
    r.pair = await inscribe({ inscriptions: [
      { tags: { contentType: 'text/plain' }, body: utf8.decode('first of two') },
      { tags: { contentType: 'application/json' }, body: utf8.decode('{"second":true}') },
    ], outputs: [{ address: me.address, amount: 10_000 }, { address: me.address, amount: 10_000 }] });
    await mine();
    // OP_RETURN text message.
    const raw = await rpc('createrawtransaction', [[], [{ data: Buffer.from('GlobalBoost news: regtest headline').toString('hex') }]]);
    const funded = await rpc('fundrawtransaction', [raw]);
    const signed = await rpc('signrawtransactionwithwallet', [funded.hex]);
    r.opreturn = await rpc('sendrawtransaction', [signed.hex]);
    await mine();
    state.basic = r;
    save();
    console.log(JSON.stringify(r, null, 1));
  },
  async family() {
    // Child of the text inscription (its parent goes back to "me"), a delegate, and a reinscription.
    const me = ownKey('me');
    const parentId = `${state.basic.text.txid}i0`;
    const parentUtxo = { txid: state.basic.text.txid, vout: 0, amount: 10_000, key: me };
    const child = await inscribe({
      inscriptions: [{ tags: { contentType: 'text/plain', parent: [parentId] }, body: utf8.decode('child of the hello inscription') }],
      outputs: [{ address: me.address, amount: 10_000 }, { address: me.address, amount: 10_000 }],
      extraInputs: [parentUtxo],
    });
    await mine();
    const delegate = await inscribe({ inscriptions: [{ tags: { delegate: `${state.basic.image.txid}i0` }, body: new Uint8Array(0) }], outputs: [{ address: me.address, amount: 10_000 }] });
    await mine();
    // Reinscription: move the child's inscription (blessed) into a new commit output, then reveal from it.
    const childOut = { txid: child.txid, vout: 0, amount: 10_000 };
    const reins = await inscribe({
      inscriptions: [{ tags: { contentType: 'text/plain' }, body: utf8.decode('reinscribed on the same boost') }],
      outputs: [{ address: me.address, amount: 10_000 }],
      commitVia: async (address, amount) => {
        // Spend the child's output (key path) plus a wallet coin into the commit address: child's boost first.
        const fundKey = ownKey('fund');
        const f = await fundOutput(fundKey.address, 100_000);
        await mine();
        const tx = new btc.Transaction();
        tx.addInput({ txid: childOut.txid, index: childOut.vout, witnessUtxo: { script: me.pay.script, amount: 10_000n }, tapInternalKey: me.pay.tapInternalKey });
        tx.addInput({ txid: f.txid, index: f.vout, witnessUtxo: { script: fundKey.pay.script, amount: 100_000n }, tapInternalKey: fundKey.pay.tapInternalKey });
        tx.addOutputAddress(address, BigInt(amount), NET);
        tx.addOutputAddress(fundKey.address, BigInt(110_000 - amount - 500), NET);
        tx.signIdx(me.priv, 0);
        tx.signIdx(fundKey.priv, 1);
        tx.finalize();
        const txid = await rpc('sendrawtransaction', [tx.hex]);
        return { txid, vout: 0 };
      },
    });
    await mine();
    state.family = { child, delegate, reins };
    save();
    console.log(JSON.stringify(state.family, null, 1));
  },
  async pending() {
    // Left unconfirmed so the live feed shows them as "in the mempool".
    const me = ownKey('me');
    const r = await inscribe({
      inscriptions: [{ tags: { contentType: 'text/html;charset=utf-8', metaprotocol: "Today's Events – December 16, 2026 | GlobalBoost Ordinal", metadata: { date: '2026-12-16', timezone: 'UTC', title: "Today's Major Events", events: [{ category: 'Science', location: 'Geneva, Switzerland', summary: 'A pending test event.', title: 'Pending headline' }] } }, body: html('Pending news') }],
      outputs: [{ address: me.address, amount: 10_000 }],
    });
    const raw = await rpc('createrawtransaction', [[], [{ data: Buffer.from('Breaking (unconfirmed): regtest OP_RETURN').toString('hex') }]]);
    const funded = await rpc('fundrawtransaction', [raw]);
    const signed = await rpc('signrawtransactionwithwallet', [funded.hex]);
    const op = await rpc('sendrawtransaction', [signed.hex]);
    state.pending = { news: r, opreturn: op };
    save();
    console.log(JSON.stringify(state.pending, null, 1));
  },
  async mine() { await mine(Number(process.argv[3] ?? 1)); console.log('height', await rpc('getblockcount')); },
  async all() {
    if ((await rpc('getblockcount')) < 110) await scenarios.setup();
    await scenarios.basic();
    await scenarios.family();
    await scenarios.pending();
  },
};

const step = scenarios[process.argv[2] ?? 'all'];
if (!step) throw new Error(`Unknown step. Use one of: ${Object.keys(scenarios).join(', ')}`);
await step();
