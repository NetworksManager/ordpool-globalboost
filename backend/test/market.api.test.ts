/**
 * Marketplace API against a real PostgreSQL: list, browse, buy, and follow the
 * chain (sold, moved, reorganised). Runs only when TEST_DATABASE_URL names a
 * database that may be wiped:
 *
 *   TEST_DATABASE_URL=postgres://ordpool:ordpool@127.0.0.1:5432/ordpool_test npm test
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import * as btc from '@scure/btc-signer';
import { base64, hex } from '@scure/base';
import { pubSchnorr } from '@scure/btc-signer/utils.js';
import { schnorr } from '@noble/curves/secp256k1.js';
import type { FastifyInstance } from 'fastify';

const url = process.env.TEST_DATABASE_URL;
const net = { bech32: 'gbrt', pubKeyHash: 111, scriptHash: 196, wif: 239 };
const key = (n: number) => new Uint8Array(32).fill(n);
const seller = key(11);
const buyer = key(12);
const p2tr = (k: Uint8Array) => btc.p2tr(pubSchnorr(k), undefined, net);
const txid = (n: number) => n.toString(16).padStart(2, '0').repeat(32);
const INSCRIPTION = `${txid(0xa1)}i0`;
const SECOND = `${txid(0xa2)}i0`;

describe.skipIf(!url)('market API (PostgreSQL)', () => {
  let app: FastifyInstance;
  let db: typeof import('../src/db/index.js');
  let sync: typeof import('../src/market/sync.js');
  const inMempool = new Set<string>();
  const blockListeners: (() => void)[] = [];
  const broadcast = vi.fn(async (..._args: unknown[]) => 'ff'.repeat(32));

  const get = async (path: string) => {
    const r = await app.inject({ method: 'GET', url: `/api/v1${path}` });
    return { status: r.statusCode, body: r.json() };
  };
  const post = async (path: string, payload: unknown) => {
    const r = await app.inject({ method: 'POST', url: `/api/v1${path}`, payload: payload as object });
    return { status: r.statusCode, body: r.json() };
  };
  const signListing = (psbt: string, signer = seller) => {
    const tx = btc.Transaction.fromPSBT(base64.decode(psbt));
    tx.updateInput(0, { tapInternalKey: pubSchnorr(signer) });
    tx.signIdx(signer, 0, [btc.SigHash.SINGLE_ANYONECANPAY]);
    return base64.encode(tx.toPSBT());
  };
  /** A signature over the right message by a key that does not own the output. */
  const forgeListing = (psbt: string, signer: Uint8Array) => {
    const tx = btc.Transaction.fromPSBT(base64.decode(psbt));
    const utxo = tx.getInput(0).witnessUtxo!;
    const digest = tx.preimageWitnessV1(0, [utxo.script], 0x83, [utxo.amount]);
    tx.updateInput(0, { tapKeySig: new Uint8Array([...schnorr.sign(digest, signer), 0x83]) }, true);
    return base64.encode(tx.toPSBT());
  };
  const output = (t: string, vout: number, value: number, k: Uint8Array, height = 100) =>
    db.query(
      `INSERT INTO outputs (txid, vout, block_height, value, script_type, address, script_hex) VALUES ($1, $2, $3, $4, 'witness_v1_taproot', $5, $6)`,
      [t, vout, height, value, p2tr(k).address, hex.encode(p2tr(k).script)],
    );
  const inscription = (id: string, number: number, kind: string, parents: string[] = []) =>
    db.query(
      `INSERT INTO inscriptions (id, number, genesis_txid, genesis_height, genesis_index, genesis_time, genesis_fee, input_index, content_type, content_kind,
                                 location_txid, location_vout, location_offset, location_height, address, output_value, parents, title)
       VALUES ($1, $2, $3, 100, 1, 1700000000, 1000, 0, $4, $5, $3, 0, 0, 100, $6, 10000, $7, $8)`,
      [id, number, id.slice(0, 64), kind === 'image' ? 'image/webp' : 'text/plain', kind, p2tr(seller).address, parents, `Item ${number}`],
    );

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    db = await import('../src/db/index.js');
    sync = await import('../src/market/sync.js');
    await db.query('DROP SCHEMA public CASCADE');
    await db.query('CREATE SCHEMA public');
    await db.migrate();
    await db.setMeta('chain', 'regtest');
    // The seller owns two inscriptions, each on its own Taproot output; the buyer has four coins.
    await output(txid(0xa1), 0, 10_000, seller);
    await output(txid(0xa2), 0, 10_000, seller);
    await inscription(INSCRIPTION, 7, 'image', [`${txid(0xcc)}i0`]);
    await inscription(SECOND, 8, 'text');
    await output(txid(0xb1), 0, 700, buyer);
    await output(txid(0xb2), 0, 900, buyer);
    await output(txid(0xb3), 0, 2_000_000, buyer);
    // This coin of the buyer holds an inscription: it must never be spent as money.
    await output(txid(0xb4), 0, 5_000_000, buyer);
    await db.query(
      `INSERT INTO inscriptions (id, number, genesis_txid, genesis_height, genesis_index, genesis_time, genesis_fee, input_index, content_kind, location_txid, location_vout, location_offset, location_height)
       VALUES ($1, 9, $2, 100, 1, 1700000000, 1000, 0, 'text', $2, 0, 0, 100)`,
      [`${txid(0xb4)}i0`, txid(0xb4)],
    );
    const { rpc } = await import('../src/lib/rpc.js');
    vi.spyOn(rpc, 'call').mockImplementation(broadcast as never);
    const { buildServer } = await import('../src/api/server.js');
    const mempool = {
      isSpentInMempool: (t: string, v: number) => inMempool.has(`${t}:${v}`),
      summary: { recommended: { halfHourFee: 2 } },
      on: () => undefined,
    };
    app = await buildServer({ indexer: null, mempool } as never, (cb) => blockListeners.push(cb));
  });

  afterAll(async () => {
    await app?.close();
    await db?.pool.end();
  });

  let listingId = 0;
  let token = '';

  it('prepares an offer for the output that holds the inscription', async () => {
    const r = await get(`/market/sell/prepare?inscription=${INSCRIPTION}&price=250000&payout=${p2tr(seller).address}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ sighash: 'SINGLE|ANYONECANPAY', postage: 10_000, price: 250_000, owner: p2tr(seller).address, inscriptionsOnOutput: 1 });
    expect(r.body.outpoint).toEqual({ txid: txid(0xa1), vout: 0 });
    // By number too, and with clear refusals.
    expect((await get(`/market/sell/prepare?inscription=7&price=250000&payout=${p2tr(seller).address}`)).status).toBe(200);
    expect((await get(`/market/sell/prepare?inscription=${INSCRIPTION}&price=100&payout=${p2tr(seller).address}`)).body.error).toMatch(/at least 546/);
    expect((await get(`/market/sell/prepare?inscription=${INSCRIPTION}&price=250000&payout=nope`)).body.error).toMatch(/not a valid GlobalBoost address/);
    // The output carries 10,000 boosts: selling it for less would give money away.
    expect((await get(`/market/sell/prepare?inscription=${INSCRIPTION}&price=9000&payout=${p2tr(seller).address}`)).body.error).toMatch(/more than the price/);
    expect((await get(`/market/sell/prepare?inscription=${txid(0xee)}i0&price=250000&payout=${p2tr(seller).address}`)).status).toBe(404);
  });

  it('stores only an offer signed by the owner', async () => {
    const prep = (await get(`/market/sell/prepare?inscription=${INSCRIPTION}&price=250000&payout=${p2tr(seller).address}`)).body;
    expect((await post('/market/listings', { inscription: INSCRIPTION, psbt: prep.psbt })).body.error).toMatch(/not signed yet/);
    expect((await post('/market/listings', { inscription: INSCRIPTION, psbt: forgeListing(prep.psbt, buyer) })).body.error).toMatch(/does not belong to the key/);
    // An offer signed for one inscription cannot be filed under another.
    expect((await post('/market/listings', { inscription: SECOND, psbt: signListing(prep.psbt) })).body.error).toMatch(/different output/);
    const ok = await post('/market/listings', { inscription: INSCRIPTION, psbt: signListing(prep.psbt) });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ price: 250_000, payout: p2tr(seller).address });
    expect(ok.body.manageToken).toMatch(/^[0-9a-f]{48}$/);
    listingId = ok.body.id;
    token = ok.body.manageToken;
  });

  it('replaces the offer when the owner lists the same output again', async () => {
    const prep = (await get(`/market/sell/prepare?inscription=${INSCRIPTION}&price=200000&payout=${p2tr(seller).address}`)).body;
    const again = await post('/market/listings', { inscription: INSCRIPTION, psbt: signListing(prep.psbt) });
    expect(again.status).toBe(200);
    const all = await get('/market/listings');
    expect(all.body.total).toBe(1);
    expect(all.body.items[0]).toMatchObject({ id: again.body.id, price: 200_000, status: 'active', pending: false });
    expect((await get('/market/listings?status=delisted')).body.items.map((l: { id: number }) => l.id)).toEqual([listingId]);
    listingId = again.body.id;
    token = again.body.manageToken;
  });

  it('browses and filters listings', async () => {
    const prep = (await get(`/market/sell/prepare?inscription=${SECOND}&price=900000&payout=${p2tr(seller).address}`)).body;
    await post('/market/listings', { inscription: SECOND, psbt: signListing(prep.psbt) });
    const all = (await get('/market/listings')).body;
    expect(all.total).toBe(2);
    expect(all.floor).toBe(200_000);
    expect(all.items[0].inscription).toMatchObject({ id: SECOND, number: 8 });
    const ids = async (query: string) => (await get(`/market/listings?${query}`)).body.items.map((l: { inscription: { number: number } }) => l.inscription.number);
    expect(await ids('kind=image')).toEqual([7]);
    expect(await ids(`collection=${txid(0xcc)}i0`)).toEqual([7]);
    expect(await ids('sort=price_asc')).toEqual([7, 8]);
    expect(await ids('sort=price_desc')).toEqual([8, 7]);
    expect(await ids('minPrice=500000')).toEqual([8]);
    expect(await ids('maxPrice=500000')).toEqual([7]);
    expect(await ids(`seller=${p2tr(seller).address}`)).toEqual([8, 7]);
    expect(await ids('q=item%208')).toEqual([8]);
    expect((await get('/market/listings?sort=random')).status).toBe(400);
    expect((await get('/market/listings?status=everything')).status).toBe(400);
    const one = (await get(`/market/inscription/${INSCRIPTION}`)).body;
    expect(one.active.price).toBe(200_000);
    expect(one.history).toHaveLength(1);
  });

  it('shows a listing with its offer and re-checks it', async () => {
    const r = (await get(`/market/listings/${listingId}`)).body;
    expect(r).toMatchObject({ verified: true, status: 'active', price: 200_000, postage: 10_000 });
    expect(r.onOutput.map((i: { id: string }) => i.id)).toEqual([INSCRIPTION]);
    expect(typeof r.psbt).toBe('string');
    expect((await get('/market/listings/999999')).status).toBe(404);
  });

  it('builds a purchase that never spends the buyer\'s own inscription, and broadcasts it once signed', async () => {
    const r = await post(`/market/listings/${listingId}/buy`, { payFrom: p2tr(buyer).address, receive: p2tr(buyer).address, feeRate: 2 });
    expect(r.status).toBe(200);
    expect(r.body.price).toBe(200_000);
    expect(r.body.cost).toBe(200_000 + r.body.fee);
    const spent = r.body.inputs.map((i: { txid: string }) => i.txid);
    expect(spent).toEqual([txid(0xb1), txid(0xb2), txid(0xa1), txid(0xb3)]);
    expect(spent).not.toContain(txid(0xb4));
    expect(r.body.outputs.padReturn.value).toBe(1_600);
    expect(r.body.outputs.inscription).toEqual({ address: p2tr(buyer).address, value: 10_000 });
    expect(r.body.outputs.seller).toEqual({ address: p2tr(seller).address, value: 200_000 });
    // The buyer's wallet signs inputs 0, 1 and 3.
    const tx = btc.Transaction.fromPSBT(base64.decode(r.body.psbt));
    for (const i of [0, 1, 3]) {
      tx.updateInput(i, { tapInternalKey: pubSchnorr(buyer) });
      tx.signIdx(buyer, i);
    }
    expect((await post('/market/broadcast', { signed: r.body.psbt })).body.error).toMatch(/not fully signed/);
    const sent = await post('/market/broadcast', { signed: base64.encode(tx.toPSBT()) });
    expect(sent.status).toBe(200);
    expect(sent.body.txid).toBe('ff'.repeat(32));
    const [method, rawHex] = broadcast.mock.calls.at(-1) as [string, string];
    expect(method).toBe('sendrawtransaction');
    expect(btc.Transaction.fromRaw(hex.decode(rawHex), { allowUnknownOutputs: true }).outputsLength).toBe(4);
  });

  it('refuses to build a purchase when the buyer lacks coins or the inscription is on the move', async () => {
    const poor = await post(`/market/listings/${listingId}/buy`, { payFrom: p2tr(key(13)).address, receive: p2tr(buyer).address, feeRate: 2 });
    expect(poor.status).toBe(400);
    expect(poor.body.error).toMatch(/three separate coins/);
    inMempool.add(`${txid(0xa1)}:0`);
    const busy = await post(`/market/listings/${listingId}/buy`, { payFrom: p2tr(buyer).address, receive: p2tr(buyer).address, feeRate: 2 });
    expect(busy.status).toBe(409);
    expect((await get('/market/listings?kind=image')).body.items[0].pending).toBe(true);
    inMempool.clear();
  });

  it('marks a listing sold when the output is spent by a transaction that pays the seller', async () => {
    const sale = txid(0xd1);
    await db.query('UPDATE outputs SET spent_txid = $1, spent_vin = 2, spent_height = 101 WHERE txid = $2 AND vout = 0', [sale, txid(0xa1)]);
    await output(sale, 2, 200_000, seller, 101);
    // Hidden from the active list at once, before the sweep has run.
    expect((await get('/market/listings')).body.total).toBe(1);
    expect(await sync.syncListings()).toEqual({ closed: 1, reopened: 0 });
    const l = (await get(`/market/listings/${listingId}`)).body;
    expect(l).toMatchObject({ status: 'sold', verified: false, closed: { txid: sale, height: 101 } });
    expect((await post(`/market/listings/${listingId}/buy`, { payFrom: p2tr(buyer).address, receive: p2tr(buyer).address })).status).toBe(409);
  });

  it('reopens the listing when that block is reorganised away', async () => {
    await db.query('UPDATE outputs SET spent_txid = NULL, spent_vin = NULL, spent_height = NULL WHERE txid = $1 AND vout = 0', [txid(0xa1)]);
    await db.query('DELETE FROM outputs WHERE txid = $1', [txid(0xd1)]);
    expect(await sync.syncListings()).toEqual({ closed: 0, reopened: 1 });
    expect((await get(`/market/listings/${listingId}`)).body).toMatchObject({ status: 'active', verified: true, closed: null });
  });

  it('marks a listing moved when the owner spends the output without being paid', async () => {
    await db.query('UPDATE outputs SET spent_txid = $1, spent_vin = 0, spent_height = 102 WHERE txid = $2 AND vout = 0', [txid(0xd2), txid(0xa1)]);
    await output(txid(0xd2), 0, 10_000, seller, 102);
    blockListeners.forEach((cb) => cb()); // a new block triggers the sweep
    await vi.waitFor(async () => expect((await get(`/market/listings/${listingId}`)).body.status).toBe('moved'));
  });

  it('delists only with the manage code, and says what delisting does not do', async () => {
    const second = (await get('/market/listings')).body.items[0];
    expect((await post(`/market/listings/${second.id}/delist`, { token })).status).toBe(403);
    expect((await post(`/market/listings/${second.id}/delist`, {})).status).toBe(403);
    const prep = (await get(`/market/sell/prepare?inscription=${SECOND}&price=800000&payout=${p2tr(seller).address}`)).body;
    const fresh = (await post('/market/listings', { inscription: SECOND, psbt: signListing(prep.psbt) })).body;
    expect((await post(`/market/listings/${fresh.id}/delist`, { token: fresh.manageToken })).body).toEqual({ id: fresh.id, status: 'delisted' });
    expect((await get('/market/listings')).body.total).toBe(0);
  });
});
