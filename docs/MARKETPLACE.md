# Marketplace

A place to list and sell GlobalBoost Ordinals, built so that the explorer never
holds a key or a coin. Sellers sign an offer in their own wallet; a buyer
completes it and pays the seller directly, in a single transaction.

This document describes the design, what each side has to trust, and what is
not built yet.

## Three ways to sign

The offer and the purchase are the same whoever signs them. What differs is
how many steps it takes.

| Wallet | Selling | Buying |
| --- | --- | --- |
| **GlobalBoost Burner** (in the browser) | Open the inscription, **Sell**, a price, hold. | Listing page, **Buy in Burner**, **Buy**, **Review**, hold. |
| **GlobalBoost Wallet** (desktop, with its own node) | From its Ordinals screen. | From its market screen. |
| **A console** (`globalboost-cli`, or the wallet's console) | The steps under "How a sale works" below: copy a command, paste the result. | The same. |

The pages put the burner first, because it is the shortest: the sell page
opens the inscription in the burner, and every listing has a **Buy in Burner**
button that opens that listing there (`#/market/<id>`). The burner speaks the
API below as it is, checks every offer and every purchase itself before it
signs, and keeps the manage code. [BURNER.md](BURNER.md) has the links and what
was tested. Somebody who needs BSTY first is sent to `/swap`
([SWAP.md](SWAP.md)).

## How a sale works

### 1. The seller signs an offer

On `/market/sell` the seller names the inscription, a price and the address to
be paid at. The explorer builds a partially signed transaction (PSBT) with

- one input: the output that holds the inscription, and
- one output: the price, paid to the seller's address.

The seller signs it in the wallet that owns the inscription:

```
walletprocesspsbt "<psbt>" true "SINGLE|ANYONECANPAY"
```

`SINGLE|ANYONECANPAY` is the signature type that makes this safe. The signature
says: this one output of mine may be spent by any transaction, as long as that
transaction pays me this amount at this address. It does not cover any other
input or output, so a buyer can add theirs, and nobody can change the price or
the address without making the signature invalid.

The explorer accepts the signed offer only if all of this holds:

- the input is the output where its own index has the inscription, unspent and
  not being spent by a transaction in the mempool;
- the amount and script in the PSBT match that output;
- the output is Taproot (`gb1p…`);
- there is exactly one payment output, to a standard address, of at least 546
  boosts;
- the signature is a valid Schnorr signature by the key that owns the output,
  of type `SINGLE|ANYONECANPAY`.

The offer is stored as it is. It is public: anyone can read it from
`GET /api/v1/market/listings/:id`.

### 2. The buyer completes it

On the listing page the buyer gives an address to pay from and an address to
receive the inscription. The explorer builds this transaction:

| Input | | Output | |
| --- | --- | --- | --- |
| 0 | buyer coin | 0 | inputs 0 and 1 together, back to the buyer |
| 1 | buyer coin | 1 | the inscription, to the buyer |
| 2 | the seller's inscription output | 2 | the price, to the seller |
| 3 and up | buyer coins that pay | 3 | change, to the buyer |

Why this shape: boosts flow from inputs to outputs in order (first in, first
out). The first two inputs fill output 0 exactly, so the seller's output lands
whole in output 1 and the inscription keeps its exact position. The seller's
signature covers "my input and the output at the same position", which is
input 2 and output 2.

The two coins at the front are the buyer's own and come straight back in
output 0. They only line things up. The explorer picks the buyer's two
smallest coins for this and the largest for the payment, and it never uses a
coin that holds an inscription.

The buyer signs in their wallet and pastes the result back:

```
walletprocesspsbt "<psbt>"
```

The explorer finalises it if needed and broadcasts it. The buyer can just as
well broadcast it from their own node.

### 3. The listing follows the chain

After every block, and after every reorganisation, listings are checked against
the indexed outputs:

| State | Meaning |
| --- | --- |
| `active` | The offered output is unspent. |
| `sold` | The output was spent by a transaction that pays the seller's address at least the price. |
| `moved` | The output was spent some other way: the owner moved the inscription, which cancels the offer. |
| `delisted` | The seller hid the listing here. |

If a reorganisation undoes the transaction that spent the output, the listing
becomes `active` again. Listings whose output is already spent disappear from
the "for sale" list immediately, without waiting for the sweep, and a listing
whose output is being spent in the mempool is marked as being bought.

## What you have to trust

**The explorer cannot take your inscription or your money.** It has no keys.
A seller's signature only authorises a sale at the signed price to the signed
address. A buyer signs a complete transaction and can read every input and
output in their wallet before signing.

What is left to trust, and how to check it:

| You are | You trust the explorer to | How to check |
| --- | --- | --- |
| Buyer | Show the right inscription for the offered output. A dishonest or broken index could show a picture that is not on that output. | The listing page links to the same inscription on the ord explorer (ord-globalboost), a separate index. The output is shown and can be checked in your own node. |
| Buyer | Build the transaction it describes. | Your wallet shows what you pay and where the outputs go. The cost breakdown on the page should match. |
| Seller | Build an offer for the price and address you typed. | Decode the PSBT in your wallet (`decodepsbt`) before signing: one input, one output, your address, your price. |
| Both | Be online and list offers fairly. | Offers are plain PSBTs. A signed offer can be published anywhere else. |

## Things to know before you sell

**Delisting does not cancel an offer.** A signed offer stays valid for as long
as the inscription sits on that output. Delisting hides it on this site, but
anyone who copied it can still complete it. To cancel for good, send the
inscription to a new address of your own. That spends the output and every
offer for it becomes worthless.

**Raise the price by moving first.** For the same reason, an older, cheaper
offer stays usable after you list at a higher price. Move the inscription to a
new output, then list it again.

**Everything on the output is sold.** If the output holds several
inscriptions, the buyer gets all of them. The sell page warns about this. The
boosts on the output (the postage) also go to the buyer.

**The boosts on the output go with it.** The explorer refuses a listing whose
output carries more boosts than the price, because the seller would be paying
the buyer. Keep inscriptions on small outputs.

**The manage code** shown after listing is what lets you delist. It is stored
in the browser that made the listing and shown once so you can keep it.

## Things to know before you buy

**Three coins.** The paying address needs at least three separate coins
(unspent outputs) without inscriptions: two to line the inscription up and one
or more to pay. If it has fewer, send yourself two small amounts first.

**SegWit or Taproot.** The paying address has to be a `gb1…` address for now.
Legacy addresses need the whole previous transaction in the PSBT, which is not
built yet.

**Races.** Two buyers can complete the same offer at the same time. Only one
transaction confirms and the other is simply invalid; the slower buyer loses
nothing. Until a purchase confirms, another buyer can still outbid its fee on
nodes that allow replacing transactions.

**Runes and rare boosts.** Coin selection avoids coins that hold inscriptions.
It does not know about rune balances or rare boosts on your coins. Pay from an
address that holds plain coins.

## Turning it off

Set `MARKET_ENABLED=false` in `.env` and restart the API. Every marketplace
endpoint then answers 501 and the pages say that the marketplace is turned
off. Existing listings stay in the database.

## API

All under `/api/v1`. Errors are `{"error": "..."}` with a 4xx status and a
sentence that says what to change.

| Method and path | What it does |
| --- | --- |
| `GET /market/listings` | Listings. `status` (`active`, `sold`, `moved`, `delisted`), `kind`, `collection` (parent inscription id), `metaprotocol`, `seller`, `q`, `minPrice`, `maxPrice` (boosts), `sort` (`newest`, `oldest`, `price_asc`, `price_desc`, `number`), `page`, `limit`. Returns `total`, `floor` and `items`. |
| `GET /market/listings/:id` | One listing with the signed `psbt`, `verified` (re-checked for this response), and `onOutput` (every inscription on the offered output). |
| `GET /market/inscription/:id` | The active listing of an inscription and its earlier ones. |
| `GET /market/sell/prepare?inscription=&price=&payout=` | The unsigned offer for the owner's wallet. |
| `POST /market/listings` | Body `{"inscription", "psbt"}`: the signed offer. Returns the listing `id` and a `manageToken`. Replaces an earlier active offer for the same output. |
| `POST /market/listings/:id/delist` | Body `{"token"}`: hides the listing. |
| `POST /market/listings/:id/buy` | Body `{"payFrom", "receive", "feeRate"}`: the purchase PSBT for the buyer's wallet, with the cost breakdown. |
| `POST /market/broadcast` | Body `{"signed"}`: a signed PSBT or raw transaction. Returns the `txid`. |

## What has been tested

- The transaction logic has unit tests with real signatures: a correct offer
  is accepted; an unsigned offer, a stranger's signature, the wrong signature
  type, a changed price, a changed address, another output and a wrong amount
  are refused; the purchase has the layout above; the seller's signature still
  verifies inside the finished transaction; the size estimate is within three
  bytes of the real size.
- The API has tests against PostgreSQL: list, replace, browse and filter, buy,
  broadcast, sold, reorganised, moved, delist. Set `TEST_DATABASE_URL` to run
  them.
- The pages were run in Chrome against that API: list five inscriptions, sort,
  filter, buy one.

**Not tested yet: a live GlobalBoost node and wallet.** The node was replaced
by a stand-in in every test above. Before opening the market to the public, do
one full sale on regtest and one small sale on mainnet with GlobalBoost Core:
`walletprocesspsbt` for both sides, broadcast, and a check that the inscription
arrives on output 1 at the same position.

## Not built yet

- Offers from buyers (bids) and collection-wide offers.
- A marketplace fee. There is none. It would be one more output in the
  purchase transaction.
- Collections as first-class pages with floor price and volume. Today a
  collection is a filter on the parent inscription or the metaprotocol.
- Paying from legacy addresses, and listing inscriptions that sit on SegWit v0
  or legacy outputs.
- Signing inside the explorer's own page. It is not planned: a page that signs
  would have to hold a key. Since 1.3.0 both sides are handed to a wallet
  instead (the burner by link, the GlobalBoost Wallet from its own screens),
  and the console steps remain for everything else.
- Sale history charts.
