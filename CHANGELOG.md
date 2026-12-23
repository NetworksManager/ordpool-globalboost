# Changelog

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
