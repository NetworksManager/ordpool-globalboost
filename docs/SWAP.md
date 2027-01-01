# Getting BSTY

`/swap` takes somebody from a card, or from whatever coin they have, to BSTY.
Each way is labelled on the page with whom it asks you to trust. The explorer
holds a key or a coin in none of them.

| Way | Label on the page | Who holds your coins in between | What the explorer does |
| --- | --- | --- | --- |
| The treasury desk: a card or any coin for BSTY from the operator's own stock. Off until the operator sets it up | **You pay first** | SimpleSwap during the payment, then the operator until it sends the BSTY. | Keeps the order, follows the payment, finds the payout on the chain. Sends nothing. |
| Atomic swap in GlobalBoost Burner: BTC, LTC or DOGE for BSTY, person to person | **Trustless** | Nobody. Each side locks on its own chain and one secret opens both locks. | A notice board for offers and the answers to them. |
| SimpleSwap: any coin (and card or bank, if set up) to LTC, BTC, DOGE or USDT | **Third party** | SimpleSwap, from your deposit until its payout. | Passes requests on with the operator's affiliate key, shows the status. |
| Biconomy: USDT for BSTY on an order book. Optional, folded away at the end of the page | **Exchange** | Biconomy, for as long as coins sit in your account there. | Shows public prices and the steps. Places no orders. |

SimpleSwap does not list BSTY, so on its own it is only a first leg. The page
joins the legs: a card or any coin to the treasury desk, which pays out BSTY;
or any coin to LTC at SimpleSwap, then LTC to BSTY person to person. The finder
at the top of the page ("What do you have?") puts the ways in order: for BTC,
LTC and DOGE the person to person swap first, for a card and everything else
the desk when there is one. The exchange is never the suggested way.

1. [The treasury desk](#1-the-treasury-desk)
2. [Atomic swaps and the board](#2-atomic-swaps-and-the-board)
3. [SimpleSwap](#3-simpleswap)
4. [Biconomy, the optional way](#4-biconomy-the-optional-way)
5. [What else was considered and not built](#5-what-else-was-considered-and-not-built)
6. [Settings](#6-settings)
7. [Working on it without keys](#7-working-on-it-without-keys)
8. [What was tested, and what was not](#8-what-was-tested-and-what-was-not)

## 1. The treasury desk

The shortest way from a credit card to BSTY. The operator of the explorer
(GlobalBoost, on ordpool.globalboost.ai) keeps a stock of BSTY in a wallet of
its own and sells from it. It is off until the operator sets it up.

It is the one way on the page where somebody is trusted to deliver after being
paid. The label says so ("You pay first"), and so does the text above the
form, before anything is paid.

### How it goes, for a buyer

| Step | Where | What happens |
| --- | --- | --- |
| 1 | Burner wallet | The buyer makes a burner wallet (one tap, no account), opens Receive and copies the BSTY address. Any other GlobalBoost address works too: it is typed or pasted into the form. |
| 2 | `/swap` | The buyer pastes the address, chooses "card or bank account" or "a coin", and types an amount. The page says about how much BSTY that buys. |
| 3 | `/swap` | "Start the order" opens an order. The explorer starts an exchange at SimpleSwap whose destination is **the operator's own address**, and writes down which BSTY address the order is for. |
| 4 | Payment provider, or the buyer's wallet | Card: the buyer pays on the payment provider's page, which asks who they are. Coin: the buyer sends the coin to the address SimpleSwap gave. |
| 5 | SimpleSwap | SimpleSwap turns the payment into the desk's intake coin (LTC unless set otherwise) and delivers it to the operator. |
| 6 | `/swap`, `/desk` | The order says "payment arrived" and how much BSTY the desk owes: what arrived, times the desk's price, rounded down to the boost. |
| 7 | The operator's wallet | The operator sends that BSTY to the buyer's address, by hand, from the treasury wallet. |
| 8 | `/swap` | The explorer sees the payment on the chain and the order says "BSTY sent", with the transaction. The buyer's burner now holds BSTY and can inscribe or buy on the market. |

The order page follows all of this by itself. Orders are remembered in the
buyer's browser, and `/swap?order=<id>` opens one from anywhere.

### Receiving: a burner that arrives funded, a typed address, or a prefunded burner

- **The buyer's own burner wallet (the default).** The buyer makes it first and
  the desk fills it. Its key was made in the buyer's browser and nobody else
  has ever seen it. This is the route the page leads through.
- **A typed address.** Any GlobalBoost address: the GlobalBoost Wallet, a paper
  wallet, a friend's address.
- **A prefunded burner, handed over.** For somebody with no wallet at all, at
  an event or over a message: GlobalBoost Burner can make a fresh burner for
  another person, put BSTY in it, and hand it over as a link or a QR code,
  with a passphrase if wanted ("Share a burner" in its README). The operator
  makes these in the treasury burner by hand. Whoever made such a burner knew
  its key, so the receiver should move the coins on to a burner of their own
  soon. The explorer never sees, stores or sends these links: a link like that
  is a key, and a server that kept them would be holding other people's money.

### Who holds what, and when

| Moment | The value is with |
| --- | --- |
| Before paying | The buyer. |
| During the payment | SimpleSwap, and for a card its payment provider. |
| **From arrival at the desk until the BSTY goes out** | **The operator.** This is the trust the label names. |
| After the payout | The buyer, at an address whose key only the buyer holds. |

What the explorer holds throughout: an order (a BSTY address, what was paid
with, the id of the SimpleSwap exchange, later the payout transaction). No key
and no coin. The intake address is a receiving address and is not secret. The
BSTY leaves from the operator's wallet by the operator's hand.

### Running the desk

1. **The treasury wallet.** A burner wallet (or a GlobalBoost Wallet) that holds
   the float: as much BSTY as you are willing to keep in a wallet you use every
   day. Keep the rest elsewhere and refill. Back it up.
2. **The intake address.** Your own receiving address for the coin the desk is
   paid in. With the default (`ltc:ltc`) that can be the treasury burner's
   Litecoin address, so payments and payouts are in one wallet.
3. **The price.** `TREASURY_RATE` is how many BSTY the desk gives for one
   intake coin. It stays as it is until you change it, and an order keeps the
   price it was made at. Set it from what BSTY and the intake coin trade for,
   with whatever margin you need for the float you tie up.
4. **Limits.** `TREASURY_MIN` and `TREASURY_MAX` are per order, in the intake
   coin. A small maximum keeps any one mistake small.
5. **The desk token.** `TREASURY_ADMIN_TOKEN` opens `/desk`. Make a long random
   one (`openssl rand -base64 32`) and keep it like a password.
6. **Day to day.** Open `/desk`. It lists what has been paid for, what each
   order is owed, and the total to send. Look at the treasury's own wallet to
   see that the payment is really there, then press "Pay from the treasury
   burner": the burner opens on Send with the address, the exact amount and
   the order id as the note. When a payment of exactly that amount confirms,
   the explorer marks the order as sent, one block later. If you paid another
   amount, or in parts, name the transaction on the order.
7. **When you cannot deliver.** `TREASURY_OPEN=false` stops new orders and
   leaves the ones already made where they are. An order you will not fill is
   cancelled with a line the buyer sees. If its payment has already arrived,
   you owe it back: the order shows your contact, and the refund is arranged
   with the buyer from there.
8. **Cards.** `TREASURY_CARD=false` leaves card and bank payments out and
   takes coins only (see the risk about the receiving wallet below).

Orders nobody paid for are deleted after sixty days. Paid ones stay: they are
the desk's books.

### What it puts at risk

| | |
| --- | --- |
| **The buyer's payment** | Between arrival and payout the buyer has paid and holds nothing. Nothing in the software enforces delivery: the operator's word and name do. Keep the promise (`TREASURY_PAYOUT_HOURS`) honest. |
| **The float** | The treasury wallet is used daily, on a device that is online. Whoever gets into that device takes what is in it. Keep it small. No key is on the explorer's server, so breaking into the server does not reach it. |
| **The price** | The rate is fixed by hand against a thin market, and the intake coin moves too. Too generous and the float is bought out; too dear and nobody uses it. The swap in front of the desk floats, so what arrives can differ from the estimate: what is owed follows what arrived. |
| **Paying before it is final** | SimpleSwap saying "finished" means it sent the coins. Look at the treasury's own wallet, and wait for confirmations, before paying a large order. |
| **Mistakes by hand** | Paying twice, or the wrong amount. The pay link carries the exact amount and the order id, one payment settles one order, and an order that is marked sent says so on the desk page. |
| **The receiving wallet of a card payment** | Payment providers often require that the wallet a card purchase goes to is the buyer's own. Here it is the operator's. Ask SimpleSwap whether their card partner allows this before taking cards at the desk; until then, `TREASURY_CARD=false`. A buyer with a card can always buy LTC into their own burner first and pay the desk with it, or swap it on the board. |
| **The law** | Selling a coin for money, as a business, is regulated in many places: registration or a licence, identity checks, record keeping, taxes. That the payout is done by hand and the code is open does not change who the seller is. This is a question for a lawyer before the desk is switched on, and not one this document can answer. |
| **The order id** | Whoever has an order's id sees that order: the address, the amounts, the status. It is long and random and is shown only to the buyer. |
| **The desk token** | Whoever has it sees every order and can mark orders as sent or cancelled. It cannot move a coin. |

### What is deliberately not built

- **Automatic payouts.** A server that pays out by itself holds a key that
  spends real coins, on a machine that faces the internet, and a bug in it (a
  payment counted twice, a wrong price) pays out too. The desk keeps the key
  with the operator and the payout a deliberate act.
- **Prefunded burner links through the explorer.** See above: such a link is a
  key.
- **The desk as a maker on the board.** The way to make the treasury trustless
  is to let it answer atomic swaps by itself: buyers would then deposit nothing
  with the operator. That needs the burner's swap engine to run without a
  browser, which it does not do today. Until then the operator can keep an
  offer on the board by hand from the same treasury burner: the trustless lane
  of the same stock, for those who bring BTC, LTC or DOGE.

### API

| Request | Answer |
| --- | --- |
| `GET /api/v1/site` | `swap.treasury`: whether there is a desk, whether it is open, its price, limits, promise and contact. |
| `GET /api/v1/treasury/quote?from=usd:usd&amount=100` | What that would buy. `problem` says in words why an amount would not work. |
| `POST /api/v1/treasury/orders` `{from, amount, address, refundAddress}` | `201` with the order, including where to pay. The destination of the payment is set on the server. |
| `GET /api/v1/treasury/orders/:id` | The order: `waiting`, `paying`, `due` (with `owed`, in boosts), `sent` (with the transaction), `failed`, `cancelled`. |
| `GET /api/v1/treasury/desk/orders` with `Authorization: Bearer <token>` | Every order, what is due first, and the total to send. |
| `POST /api/v1/treasury/desk/orders/:id/sent` `{txid}` | Names the payment of an order that did not match by itself. The transaction has to be in a block and pay the order's address. |
| `POST /api/v1/treasury/desk/orders/:id/cancel` `{note}` | Cancels an order that was not sent. |

Everything answers `501` while there is no desk, and new orders `503` while
it is closed. Opening orders is limited to 6 a minute per internet address.

## 2. Atomic swaps and the board

The swap itself is GlobalBoost Burner's (`src/core/swap` in
globalboost-burner-wallet, and its `docs/UNIVERSAL.md`). Two burners agree on
terms, each locks its side in a hash-timelock on its own chain, and the same
secret opens both. Either both sides get what they agreed, or both get their
own back after a set time.

What two people were missing was a place to find each other. A maker had to
send the offer link to a taker by some other channel, and the taker had to send
an answer link back. The board is that place, and nothing more.

### How it goes

| Step | Where | What happens |
| --- | --- | --- |
| 1 | Burner (maker) | **Swap, Make an offer**: what you give, what you want. Nothing is locked. |
| 2 | Explorer | The maker pastes the offer link under **Make your own offer**. The board checks it and lists it. |
| 3 | Explorer, then burner (taker) | **Take in Burner** opens the offer in the taker's burner (`#/swap/o/<offer>`). The taker presses **Take this offer**. Nothing is locked. |
| 4 | Explorer | The taker pastes the answer link the burner then shows. The board checks that it belongs to the offer and keeps it for the maker. |
| 5 | Explorer, then burner (maker) | The maker sees the answer under **Your offers** and opens it in the burner (`#/swap/t/<answer>`), reviews the lock and holds to lock. |
| 6 | The two chains | From here on both burners read everything from the chains: the taker locks after the maker's lock is confirmed, the maker collects, the taker collects with the secret that shows. |

### What the board checks

An offer is the burner's own text: `o` followed by base64url of a JSON with its
keys in a fixed order (`encodeOffer` in the burner's `terms.ts`). The board
reads it with the burner's rules (`backend/src/lib/swapboard.ts`) and lists it
only if:

- it is version 1, with a valid hash and two valid public keys;
- both sides are the network's own coin, on GlobalBoost, Bitcoin, Litecoin or
  Dogecoin, and **exactly one side is BSTY**;
- the refund times are inside the burner's own limits (the taker's window at
  least four hours, the gap at least six, both together at most a week);
- it has not expired.

An answer is accepted only if it is that offer with a taker added and nothing
else changed, which is the check the maker's burner makes before it locks, and
only while enough time is left to start.

Offers with tokens, NFTs or inscriptions are good offers in the burner. They
are just not listed here: send those links directly.

### What the board cannot do

- **It cannot see whether a maker has the coins.** It knows that the text is an
  offer the burner accepts. The burner checks every lock on its chain before
  the other side locks anything.
- **It cannot stop somebody from walking away.** The maker locks first. If the
  taker never follows, the maker's coins come back at the maker's refund time,
  24 hours after the answer with the burner's defaults. A taker who locked and
  is never collected from gets theirs back after 12. Nobody loses coins this
  way, but they are out of reach for that long. The page says so.
- **It does not know when an offer has been used.** An offer is one swap. The
  maker takes it off the board after locking; otherwise it stays until it
  expires, and later answers simply lead nowhere.
- **It is public.** An offer contains two public keys of the burner that made
  it. Answers are shown only to the maker, who proves it with a manage code
  (kept as a hash on the server, and in the maker's browser).

### The burner's own warning applies

GlobalBoost Burner calls its swaps a preview. They pass their tests against
chains that run in memory, but as of burner 0.2.0 no swap has been made on a
live network. The page repeats that and says to start small. Before the swap
path is announced, do what the burner's `docs/UNIVERSAL.md` lists under "Before
real use", beginning with one small BSTY for LTC swap between two burners
through this board.

### API

All under `/api/v1`. Amounts are in the smallest unit of each coin.

| Method and path | What it does |
| --- | --- |
| `GET /swap/offers` | Open offers. `give` and `want` (`bsty`, `btc`, `ltc`, `doge`) are the maker's side: `give=bsty` lists people who sell BSTY. `sort`: `rate` (best for a taker first), `newest`, `amount`. `page`, `limit`. |
| `GET /swap/offers/:id` | One offer, with `open` and the number of answers. |
| `POST /swap/offers` | Body `{"offer"}`: the link or text from the burner. Returns the offer and a `manageToken`. |
| `POST /swap/offers/:id/answers` | Body `{"answer"}`: the taker's link or text. |
| `POST /swap/offers/:id/answers/read` | Body `{"token"}`: the answers, for the maker. |
| `POST /swap/offers/:id/close` | Body `{"token"}`: takes the offer off the board. |

Migration 4 adds `swap_offers` and `swap_answers`. Rows older than 30 days are
removed when a new offer comes in. `SWAP_BOARD_ENABLED=false` turns the board
off (the endpoints answer 501); two people can still swap by sending each other
the links.

## 3. SimpleSwap

[SimpleSwap](https://simpleswap.io) is a swap service run by a separate
company. Somebody names two currencies, an amount and the address that should
receive the result. SimpleSwap answers with a deposit address. They send their
coins there, and SimpleSwap sends the other coin to their address.

### What the explorer does

The browser talks to the explorer's own API, and the backend talks to
SimpleSwap's public API (`https://api.simpleswap.io/v3`) with the operator's
affiliate key in the `x-api-key` header. The key never reaches a browser. The
site's Content Security Policy already forbids pages from contacting any other
server, so this is also the only way it could work.

| Explorer | SimpleSwap |
| --- | --- |
| `GET /api/v1/swap/currencies` | `GET /v3/currencies` (kept ten minutes) |
| `GET /api/v1/swap/pairs?from=btc:btc&fixed=` | `GET /v3/pairs/{ticker}/{network}` (kept five minutes) |
| `GET /api/v1/swap/estimate?from=&to=&amount=&fixed=` | `GET /v3/estimates` and `GET /v3/ranges` |
| `POST /api/v1/swap/exchanges` | `POST /v3/exchanges` |
| `GET /api/v1/swap/exchanges/:id` | `GET /v3/exchanges/{id}` (asked at most every five seconds) |

A currency is named `ticker:network`, as SimpleSwap's list has it: `btc:btc`,
`usdt:eth`, `usdt:trx`.

The page shows the estimate and the smallest amount the pair takes, checks the
address against the pattern SimpleSwap publishes, asks for a refund address,
and makes the person confirm the address and its network before it asks for a
deposit address. After that it shows the deposit address, the exact amount, a
memo where the network needs one, and the status until the exchange is over:
waiting, confirming, exchanging, sending, finished (or failed, refunded,
expired). Exchange ids are kept in the browser so the page can show them
again. For a deposit in BTC there is a **Pay from Burner** button, which opens
the burner's Send screen with the address and amount filled in.

### What you trust

- **SimpleSwap, with the coins you send it**, from the deposit until the
  payout. The explorer cannot reverse or speed up a swap, and it is not a party
  to it. Questions about an exchange go to SimpleSwap's support, with the
  exchange id.
- SimpleSwap can hold an exchange for checks under its own rules.
- The explorer, to pass on the address you typed. The page shows the address
  SimpleSwap confirmed ("Paid out to"). Compare it with yours before you send.
- A floating rate follows the market until the deposit is exchanged. A fixed
  rate holds if the deposit arrives in time.

### Setting it up

The site owner has to make a key:

1. Sign up at <https://partners.simpleswap.io> (the SimpleSwap Affiliate
   Program).
2. Open **API** in the web tools and create a key. Keys have a type there:
   **Crypto**, **Fiat** or **All types**. The reward is 0.4% by default and
   can be raised there; a higher reward makes the rate people see worse. The
   explorer sends no fee of its own, so what is set there is what applies.
3. Put a Crypto or All types key in the server's `.env` as
   `SIMPLESWAP_API_KEY` and restart the API (`docker compose up -d api`).

SimpleSwap asks that a key be treated like a password. It belongs in the
server's `.env` and nowhere else: not in the repository, not in a chat, not in
a screenshot. If one gets out, delete it on that page and make a new one.

Without a key, this part of the page says that it is not set up and links to
simpleswap.io. Everything else on the page works.

**Card and bank payments.** Set a Fiat or All types key as
`SIMPLESWAP_FIAT_API_KEY` and fiat currencies appear in the list (one All
types key may be used for both settings). Creating such an exchange answers with a link to a payment provider's
page, where the person pays and is asked who they are. The explorer only shows
that link. From fiat the path continues like any other: to LTC and the board,
or to USDT and the exchange.

**The visitor's internet address.** SimpleSwap's API accepts the end user's
address in an `x-client-ip` header. The explorer does not send it: SimpleSwap
sees the server. If SimpleSwap asks for it, set
`SIMPLESWAP_FORWARD_CLIENT_IP=true`; the privacy page then says so.

**Limits.** Creating an exchange is limited to 10 a minute per internet
address, estimates to 90, status checks to 120.

## 4. Biconomy, the optional way

[Biconomy](https://www.biconomy.com) is an exchange that lists BSTY against
USDT. Buying there takes an account, which is between the person and the
exchange, then a deposit, an order and a withdrawal. It is the longest way, so
the page keeps it folded away at the end, marked optional, and the finder never
suggests it. It is there for people who trade on exchanges anyway, and because
its order book is the one public price for BSTY.

The explorer reads two public endpoints, without a key
(`GET /api/v3/tickers` and `GET /api/v3/depth` at `https://api.biconomy.com`),
at most every thirty seconds, and shows:

- the last price, the best buy and sell prices and how far apart they are, and
  a day's volume;
- what an amount of USDT would buy against the order book right now, before
  the exchange's fees (`GET /api/v1/swap/bsty-market?spend=25`);
- a warning when the book is too thin for the amount, or the market is quiet
  (a wide gap between buy and sell, little traded in a day). BSTY/USDT is a
  small market, and a limit order usually does better than buying at market.

Under it is the way as a list to tick off: open an account, get USDT into it
(with a button that sets the SimpleSwap form to USDT), buy BSTY, withdraw it to
an address of your own. The ticks stay in the browser.

**Why the explorer does not trade for you.** Biconomy's trading API takes an
API key and a secret and signs each request with them. A web page that asks for
those holds the keys to somebody's exchange account. That is custody by another
name, and it is the one thing this project does not do. The same goes for
deposits and withdrawals. What is safe and practical is built: prices, the
order book, and the way.

`BICONOMY_ENABLED=false` removes it from the page. `BICONOMY_SYMBOL` and
`BICONOMY_TRADE_URL` name the pair and the page the buttons open.

## 5. What else was considered and not built

**A server that pays out by itself.** The first version of this document set
out why a prefunded account that swaps automatically was not built: the server
would hold a key that spends real coins. The treasury desk (section 1) is what
came of it: the same stock and the same short path for the buyer, with the key
and the payout left in the operator's hands.

**BSTY on SimpleSwap itself.** The shortest path of all would be SimpleSwap
listing BSTY. That is theirs to decide: a project can apply to them for a
listing. When it happens, BSTY appears in the currency list and the first leg becomes
the whole way, with no change here.

**A price from the explorer.** The board shows each offer's own rate and the
exchange card shows Biconomy's price. The explorer does not compute a price of
its own, and does not say which rate is fair.

## 6. Settings

In `.env` (see `.env.example`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `SWAP_BOARD_ENABLED` | `true` | The atomic swap notice board. |
| `SWAP_BOARD_MAX_OPEN` | `500` | Most offers open at one time. |
| `SIMPLESWAP_API_KEY` | | Affiliate key from partners.simpleswap.io (type Crypto or All types). Empty: that part of the page is off. |
| `SIMPLESWAP_FIAT_API_KEY` | | Key for card and bank exchanges (type Fiat or All types). Optional. |
| `SIMPLESWAP_FORWARD_CLIENT_IP` | `false` | Send the visitor's internet address to SimpleSwap. |
| `SIMPLESWAP_API_URL` | `https://api.simpleswap.io` | For the stand-in below. |
| `TREASURY_ENABLED` | `false` | The treasury desk. It only opens when every setting below that has no default is there; the API's log says which one is missing. |
| `TREASURY_INTAKE_ADDRESS` | | Your own receiving address for the intake coin. Every payment is delivered there. |
| `TREASURY_RATE` | | BSTY given for one intake coin. |
| `TREASURY_ADMIN_TOKEN` | | Opens `/desk`. At least 24 characters. |
| `TREASURY_INTAKE` | `ltc:ltc` | The coin the desk is paid in, as SimpleSwap names it (`ticker:network`). |
| `TREASURY_INTAKE_EXTRA_ID` | | Memo or tag of the intake address, for coins that need one. |
| `TREASURY_MIN`, `TREASURY_MAX` | | Smallest and largest order, in the intake coin. |
| `TREASURY_PAYOUT_HOURS` | `24` | How soon you promise to send. Shown to buyers. |
| `TREASURY_CONTACT` | | An email address or https link buyers can reach the desk at. |
| `TREASURY_NAME` | `GlobalBoost` | Who runs the desk, as the page names them. |
| `TREASURY_OPEN` | `true` | `false`: no new orders for now. Orders already made go on. |
| `TREASURY_CARD` | `true` | `false`: coins only, no card or bank payments at the desk. |
| `BICONOMY_ENABLED` | `true` | The optional exchange part. No key is involved. |
| `BICONOMY_SYMBOL` | `BSTY_USDT` | The pair. |
| `BICONOMY_TRADE_URL` | `https://www.biconomy.com/exchange/BSTY_USDT` | The page the buttons open. |
| `BICONOMY_API_URL` | `https://api.biconomy.com` | For the stand-in below. |
| `BURNER_URL` | `https://burner.globalboost.ai/` | The burner the buttons open. |

The server has to be able to reach `api.simpleswap.io` and `api.biconomy.com`
over HTTPS. `GET /api/v1/site` reports what is switched on, without anything
secret.

## 7. Working on it without keys

`scripts/dev/swap-standin.mjs` answers like SimpleSwap and Biconomy, with
made-up currencies and prices. Exchanges move from waiting to finished by
themselves, about ten seconds a step.

```bash
node scripts/dev/swap-standin.mjs      # http://127.0.0.1:3900

# in another terminal, with the usual backend settings:
SIMPLESWAP_API_URL=http://127.0.0.1:3900 SIMPLESWAP_API_KEY=standin-key \
SIMPLESWAP_FIAT_API_KEY=standin-fiat-key BICONOMY_API_URL=http://127.0.0.1:3900 npm run dev

# the same, with a treasury desk (a made-up address and a throwaway token):
TREASURY_ENABLED=true TREASURY_INTAKE_ADDRESS=ltc1qtreasuryaddressxxxxxxxxxxxxxxxxxxxxxx \
TREASURY_RATE=2500 TREASURY_MIN=0.05 TREASURY_MAX=5 TREASURY_ADMIN_TOKEN=$(openssl rand -base64 32) ...
```

Nothing in it is real: no coins, no prices.

## 8. What was tested, and what was not

- **The board reads what the burner writes.** `backend/test/swapboard.test.ts`
  uses offers and answers made by the burner's own encoder (burner commit
  84f9cd0; the fixture says how). It accepts what the burner accepts, refuses
  an expired offer where the burner does, and refuses an answer to another
  offer or one with a changed amount.
- **The board API against PostgreSQL** (`backend/test/swap.api.test.ts`, with
  `TEST_DATABASE_URL`): post, list, filter, answer, read with the manage code
  only, close, expire, the limit on open offers.
- **The SimpleSwap and Biconomy clients** (`backend/test/simpleswap.test.ts`)
  against stand-ins: the documented paths and body, the key in the header and
  in nothing that comes back, every kind of failure in words, the fiat key for
  fiat currencies, order book prices.
- **The treasury desk** (`backend/test/treasury.test.ts`, and
  `backend/test/treasury.api.test.ts` with `TEST_DATABASE_URL`): what is owed,
  in whole numbers and rounded down; off unless every setting is there; a card
  order whose payment goes to the operator's address with the fiat key and a
  coin order with the other key; the order following the payment; marked as
  sent only by a payment of exactly what is owed, to the right address, after
  it fell due, and one payment for one order; the desk page behind its token;
  naming a payment; cancelling; closed for new orders; coins only. In Chrome
  against the stand-in: the whole way from the form to "BSTY sent", on the
  buyer's page and on the desk page.
- **Which key reads what** (`backend/test/simpleswap.test.ts`): pairs, limits,
  estimates and exchanges with a card or bank currency go out with the fiat (or
  all types) key and everything else with the plain key; an exchange is read
  with the key that made it.
- **The pages, in Chrome,** against the stand-in and a real PostgreSQL: search
  a currency, estimate, a wrong address caught, create an exchange, watch the
  status move, find it again after a reload; put a burner-made offer on the
  board, send a wrong answer and a right one, open the answer link, take the
  offer off; the finder.

**Not tested: SimpleSwap's and Biconomy's live servers.** The build machine
could not reach them, so every request was answered by a stand-in. For
SimpleSwap, every request this explorer makes and every field it reads was then
checked against the official API reference (https://api.simpleswap.io/docs):
paths, query and body fields, the `{result, traceId}` envelope, the exchange
object (`addressFrom` is the deposit address, `expectedAmount` the amount to
send, `amountFrom` what has arrived), ranges, pairs and statuses. Answers are
still read leniently (`normalizeExchange` and friends accept camelCase and
snake_case). That is a check against documentation, not against the running
service. Before announcing: set the keys, make one small real exchange from the
page, and look at `GET /api/v1/swap/bsty-market` on the server. If a field is
named differently, `backend/src/lib/simpleswap.ts` is the one place to change.

**Not tested: the desk with real money.** No payment has gone through it. Do
one small order yourself, by card and with a coin, before telling anybody.

**Not tested: a swap on live chains.** See "The burner's own warning applies"
above.
