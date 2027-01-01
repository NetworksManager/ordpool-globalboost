# Getting BSTY

`/swap` takes somebody from whatever coin they have to BSTY. There are three
ways, each labelled on the page with whom it asks you to trust. The explorer
holds a key or a coin in none of them.

| Way | Label on the page | Who holds your coins in between | What the explorer does |
| --- | --- | --- | --- |
| Atomic swap in GlobalBoost Burner: BTC, LTC or DOGE for BSTY, person to person | **Trustless** | Nobody. Each side locks on its own chain and one secret opens both locks. | A notice board for offers and the answers to them. |
| SimpleSwap: any coin (and card or bank, if set up) to LTC, BTC, DOGE or USDT | **Third party** | SimpleSwap, from your deposit until its payout. | Passes requests on with the operator's affiliate key, shows the status. |
| Biconomy: USDT for BSTY on an order book | **Exchange** | Biconomy, for as long as coins sit in your account there. | Shows public prices and the steps. Places no orders. |

SimpleSwap does not list BSTY, so on its own it is only a first leg. The page
joins the legs: any coin to LTC at SimpleSwap, then LTC to BSTY person to
person; or any coin to USDT, then BSTY on the exchange. The finder at the top
of the page ("What do you have?") puts the ways in order.

1. [Atomic swaps and the board](#1-atomic-swaps-and-the-board)
2. [SimpleSwap](#2-simpleswap)
3. [Biconomy](#3-biconomy)
4. [What was considered and not built](#4-what-was-considered-and-not-built)
5. [Settings](#5-settings)
6. [Working on it without keys](#6-working-on-it-without-keys)
7. [What was tested, and what was not](#7-what-was-tested-and-what-was-not)

## 1. Atomic swaps and the board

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

## 2. SimpleSwap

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

## 3. Biconomy

[Biconomy](https://www.biconomy.com) is an exchange that lists BSTY against
USDT. Buying there takes an account, which is between the person and the
exchange.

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

## 4. What was considered and not built

**A prefunded account that swaps small amounts automatically.** The idea: the
operator keeps a float of BSTY in a hot wallet, a visitor sends BTC, LTC, DOGE
or USDT to an address, and the server pays out BSTY at a quoted price.

It would be the smoothest path. It is not built, because it changes what the
project is:

| | |
| --- | --- |
| **Custody** | The server would hold a key that spends real coins, and would hold each visitor's deposit between arrival and payout. Every other part of the explorer works without a single key on the server. |
| **A hot wallet on a public web server** | Whoever breaks into the server takes the float. So does a bug in the payout code: a wrong price, a deposit counted twice, a payout to the wrong address. |
| **Price** | The float has to be priced against a thin market. Quote too low and it is drained; quote too high and nobody uses it. Somebody has to watch it and refill it. |
| **Reversals** | A deposit can be replaced or reorganised away after a payout went out. Waiting for confirmations fixes that and takes the smoothness with it. |
| **The law** | Taking one coin and paying out another as a business is regulated in many places, with registration and identity checks. That is a question for a lawyer before a line of code, and not one this document can answer. |

If it is ever built, the way to keep it honest is to make it a **maker on the
board**: a burner, run by the operator, that posts offers and answers takers by
itself. Each swap is then an ordinary atomic swap, visitors deposit nothing
with the operator, and the float at risk is what is locked in open swaps. That
needs the burner's swap engine to run without a browser, which it does not do
today.

**BSTY on SimpleSwap itself.** The shortest path of all would be SimpleSwap
listing BSTY. That is theirs to decide: a project can apply to them for a
listing. When it happens, BSTY appears in the currency list and the first leg becomes
the whole way, with no change here.

**A price from the explorer.** The board shows each offer's own rate and the
exchange card shows Biconomy's price. The explorer does not compute a price of
its own, and does not say which rate is fair.

## 5. Settings

In `.env` (see `.env.example`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `SWAP_BOARD_ENABLED` | `true` | The atomic swap notice board. |
| `SWAP_BOARD_MAX_OPEN` | `500` | Most offers open at one time. |
| `SIMPLESWAP_API_KEY` | | Affiliate key from partners.simpleswap.io (type Crypto or All types). Empty: that part of the page is off. |
| `SIMPLESWAP_FIAT_API_KEY` | | Key for card and bank exchanges (type Fiat or All types). Optional. |
| `SIMPLESWAP_FORWARD_CLIENT_IP` | `false` | Send the visitor's internet address to SimpleSwap. |
| `SIMPLESWAP_API_URL` | `https://api.simpleswap.io` | For the stand-in below. |
| `BICONOMY_ENABLED` | `true` | The exchange card. No key is involved. |
| `BICONOMY_SYMBOL` | `BSTY_USDT` | The pair. |
| `BICONOMY_TRADE_URL` | `https://www.biconomy.com/exchange/BSTY_USDT` | The page the buttons open. |
| `BICONOMY_API_URL` | `https://api.biconomy.com` | For the stand-in below. |
| `BURNER_URL` | `https://burner.globalboost.ai/` | The burner the buttons open. |

The server has to be able to reach `api.simpleswap.io` and `api.biconomy.com`
over HTTPS. `GET /api/v1/site` reports what is switched on, without anything
secret.

## 6. Working on it without keys

`scripts/dev/swap-standin.mjs` answers like SimpleSwap and Biconomy, with
made-up currencies and prices. Exchanges move from waiting to finished by
themselves, about ten seconds a step.

```bash
node scripts/dev/swap-standin.mjs      # http://127.0.0.1:3900

# in another terminal, with the usual backend settings:
SIMPLESWAP_API_URL=http://127.0.0.1:3900 SIMPLESWAP_API_KEY=standin-key \
SIMPLESWAP_FIAT_API_KEY=standin-fiat-key BICONOMY_API_URL=http://127.0.0.1:3900 npm run dev
```

Nothing in it is real: no coins, no prices.

## 7. What was tested, and what was not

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

**Not tested: a swap on live chains.** See "The burner's own warning applies"
above.
