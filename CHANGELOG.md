# Changelog

## 1.1.0

**Boost terminology.** The explorer now says boost and boosts (1 BSTY = 100,000,000 boosts) and boost/vB for
fee rates, as the GlobalBoost Wallet does: fee cards, blocks, the mempool, inscription and boost pages, rarity
badges, the API page and the footer. `/boost/<n>` is the boost page; `/sat/<n>` links keep working. API field
names from ord (`sat`, `satInfo`, `satpoint`, `firstSat`, `/r/sat/`) are unchanged for the wallet and ord tools.

**Live news feed** at `/news`, with a widget on the dashboard: “Today's Major Events” inscriptions and OP_RETURN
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
browser with a one-time key, a recovery file, and a reveal or sweep broadcast from the page. No OP_RETURN outputs.

**Ecosystem links** in the header menu, every page's footer and `/ecosystem`.

**API.** `GET /api/v1/news`, `/opreturns`, `/facets/:field`, `/inscription/:id/related`, `/boost/:n`,
`/address/:address/utxo/pending`; `POST /api/v1/tx`; filters on `/inscriptions`; more fields on
`/inscription/:id`; a `feed` WebSocket message. Database migration 2 adds decoded metadata, news, curse and
ord-number columns and indexes; existing rows are filled in once when the indexer starts.
