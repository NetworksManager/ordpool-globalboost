# Changelog

## 1.3.0

**The burner wallet, one click away.** GlobalBoost Burner (burner.globalboost.ai) is now the explorer's wallet.
"Create a burner wallet" is in the header and on the dashboard; every listing has **Buy in Burner**; the sell page
and every inscription page open that inscription in the burner, where **Sell** is one price and one hold; the
inscribe tool has **Pay from Burner** (the commit address and exact amount, filled in) and a **Burner** tab. The
hand-offs are links that open the burner in its own tab. No key and no coin passes through the explorer, and the
seller-signed offers of the market are unchanged. `docs/BURNER.md` lists every link and what is left to do on the
burner's side.

**Get BSTY** at `/swap`, with a card on the dashboard and on the market. Each way is labelled with whom it asks
you to trust, and a finder ("What do you have?") puts them in order:

- *You pay first:* the **treasury desk**, the shortest way from a credit card to BSTY. The operator sells BSTY from
  a wallet of its own. A buyer pastes the address of a burner wallet made a moment ago (or any address), pays by
  card or with a coin through SimpleSwap, and the operator sends the BSTY; the buyer's burner arrives funded. The
  explorer keeps the order, follows the payment, works out what is owed in whole boosts, and finds the payout on
  the chain. It holds no key and sends nothing: the operator pays out by hand, from `/desk`, which lists what is
  due and opens the treasury's burner on each payment. **Off by default.** It needs the `TREASURY_` settings in
  `.env` (an intake address, a price, a desk token), and a decision by the operator: buyers pay before delivery,
  and selling coins for money is regulated in many places. Migration 5.

- *Trustless:* atomic swaps between BSTY and BTC, LTC or DOGE, person to person, in the burner. The explorer is
  the notice board where offers and the answers to them meet. It reads the burner's own offer text and holds
  nothing.
- *Third party:* SimpleSwap, for any other coin (and card or bank payments with the fiat key). The explorer passes
  requests on with the operator's affiliate key, which stays on the server, and follows each exchange to its end.
  **Needs `SIMPLESWAP_API_KEY`** from partners.simpleswap.io; without it that part of the page says so.
- *Exchange (optional):* BSTY/USDT on Biconomy, from its public prices: last price, order book, what an amount
  would buy, and the steps as a list to tick off. It is the longest way, so it is folded away at the end of the
  page and never the suggested one. The explorer never asks for exchange keys and places no orders.

SimpleSwap takes two keys: `SIMPLESWAP_API_KEY` (type Crypto or All types) for coin to coin, and
`SIMPLESWAP_FIAT_API_KEY` (type Fiat or All types) for anything with a card or bank currency in it. Each request
goes out with the right one, and an exchange is read with the key that made it. The client follows SimpleSwap's
API reference: the amount to send, the memo or tag flag, currencies that are switched off, and optional fields.

`docs/SWAP.md` has the design, the trust each way asks for, how to run the desk and what it puts at risk, what
was considered and not built (automatic payouts), and what was and was not tested.

**Simple inscribe.** `/inscribe` opens on a short form, "Simple": take or choose a photo, or write a few words,
give it a title if you like, paste an address, press one button. Pictures are made small in the browser (Small, Standard, Large, or the original), which
also leaves out what the camera wrote into them. The fee is the recommended one. "Advanced" is the earlier form with every field
(tags, categories, places, news and event fields, metaprotocol, parent, delegate, raw metadata),
unchanged, and links with a template or an inscription to copy open it directly.

**Privacy.** The web server no longer keeps an access log unless `ACCESS_LOG` says so. `/privacy` tells visitors
what the explorer sees and keeps, from what the server reports about this installation, and how to show it less:
Tor Browser, the burner's local mode, a fresh burner, your own node. `docs/PRIVACY.md` is the operator's side,
including how to run the explorer as an onion service.
**Updating from 1.2.0 turns the access log off.** Set `ACCESS_LOG=stdout` in `.env` to keep it.

**Ecosystem.** The burner, the GlobalBoost Wallet (with its node, miner and Tor) and bsty-miner are in the header
menu, the dashboard, the footer and `/ecosystem`, with their source on GitHub. The menu has a row of its own in
the header, so the search box keeps its room.

**API.** `GET /api/v1/swap/offers`, `/swap/offers/:id`, `/swap/currencies`, `/swap/pairs`, `/swap/estimate`,
`/swap/exchanges/:id`, `/swap/bsty-market`, `/site`; `POST /swap/offers`, `/swap/offers/:id/answers`,
`/swap/offers/:id/answers/read`, `/swap/offers/:id/close`, `/swap/exchanges`. Migration 4 adds the swap board's two
tables.

**Settings** (all optional, in `.env.example`): `SIMPLESWAP_API_KEY`, `SIMPLESWAP_FIAT_API_KEY`,
`SIMPLESWAP_FORWARD_CLIENT_IP`, `BICONOMY_ENABLED`, `BICONOMY_SYMBOL`, `BICONOMY_TRADE_URL`, `SWAP_BOARD_ENABLED`,
`SWAP_BOARD_MAX_OPEN`, `BURNER_URL`, `ACCESS_LOG`, `ONION_URL`. The Docker setup is the same; the server now has to
reach api.simpleswap.io and api.biconomy.com.

**Also.** GitHub CI runs the marketplace and swap board tests against PostgreSQL. `scripts/dev/swap-standin.mjs`
stands in for SimpleSwap and Biconomy when working on the page without keys.

## 1.2.0

**GitHub is the source of truth.** The code now lives at github.com/NetworksManager/ordpool-globalboost, with
Bitbucket and GitLab as copies. `.github/workflows/mirror.yml` pushes `main` and the tags to both after every
push, once the two tokens in `docs/MIRRORING.md` are set. Source links in the explorer point to GitHub.

**Marketplace** at `/market`: list an inscription for sale, browse and filter listings, buy. Sellers sign an
offer in their own wallet (a PSBT signed SINGLE|ANYONECANPAY); a buyer completes it and pays the seller directly
in one transaction. The explorer checks every offer against the chain, follows sales and reorganisations, and
never holds keys or coins. Design, trust assumptions and what is not built yet: `docs/MARKETPLACE.md`.

**Image resizer** in the inscribe tool, ported from the BSTY Paper Wallet: resize in the browser, keep the shape
or fill or fit a box, choose WebP, AVIF, JPEG or PNG and a quality, stay under a size limit, several pictures at
once. Nothing is uploaded.

**Video resizer** in `tools/video-resizer`, built on HandBrake CLI: shrinks a video to a size target (380 kB by
default) with H.265, AV1 or H.264 on your own computer, with optional hardware encoders. The inscribe tool shows
the command for a chosen video.

**On-chain messages.** The short messages in the news feed are now called on-chain messages everywhere: pages,
API and documentation. The feature is unchanged. `GET /api/v1/messages` is the list's new address (the earlier
one still answers). Transaction outputs that carry data have a decoded `message`.

**API.** `GET /api/v1/market/listings`, `/market/listings/:id`, `/market/inscription/:id`,
`/market/sell/prepare`; `POST /market/listings`, `/market/listings/:id/delist`, `/market/listings/:id/buy`,
`/market/broadcast`. Migration 3 adds the listings table.

**Also.** The header fits the longer menu on mid-size screens. The front end has unit tests (`npm test`).
`docs/ROADMAP.md` says where every planned improvement stands.

## 1.1.0

**Boost terminology.** The explorer now says boost and boosts (1 BSTY = 100,000,000 boosts) and boost/vB for
fee rates, as the GlobalBoost Wallet does: fee cards, blocks, the mempool, inscription and boost pages, rarity
badges, the API page and the footer. `/boost/<n>` is the boost page; `/sat/<n>` links keep working. API field
names from ord (`sat`, `satInfo`, `satpoint`, `firstSat`, `/r/sat/`) are unchanged for the wallet and ord tools.

**Live news feed** at `/news`, with a widget on the dashboard: “Today's Major Events” inscriptions and on-chain
messages as soon as they enter the mempool and again when they confirm, filterable by category, place, text and
date, sortable by chain order or news date, readable by day or by event, with sandboxed previews.

**Inscription pages** show every indexed field and link each one to matching inscriptions: decoded metadata
(title, date, categories, places, tags), ord number, charms and curse reason, boost and boost point, Ethereum
teleburn address, delegates, parents and children. New tabs for raw content, metadata JSON, news events and the
full API response; related inscriptions; previous and next news; a waiting page for unconfirmed reveals.

**Explore** at `/explore` (and `/inscriptions`): any combination of filters with facet counts and shareable links.
Search also accepts ord numbers (`-611`, `ord 611`) and free text.

**Inscribe** at `/inscribe`: forms for content, event-style or other metadata, metaprotocol, delegate and parent,
with preview, CBOR size, fee in boosts and curse warnings. Finish in the GlobalBoost Wallet, or directly in the
browser with a one-time key, a recovery file, and a reveal or sweep broadcast from the page. Inscriptions only.

**Ecosystem links** in the header menu, every page's footer and `/ecosystem`.

**API.** `GET /api/v1/news`, `/messages`, `/facets/:field`, `/inscription/:id/related`, `/boost/:n`,
`/address/:address/utxo/pending`; `POST /api/v1/tx`; filters on `/inscriptions`; more fields on
`/inscription/:id`; a `feed` WebSocket message. Database migration 2 adds decoded metadata, news, curse and
ord-number columns and indexes; existing rows are filled in once when the indexer starts.
