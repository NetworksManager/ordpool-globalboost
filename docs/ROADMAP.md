# Roadmap

Where each requested improvement stands after 1.3.0. "Done" means it is in the
code and tested as described; "Partly" names what exists and what is missing;
"Planned" is ordered by impact within each section.

## In 1.3.0

| Item | State |
| --- | --- |
| Burner wallet hand-offs: create a wallet, buy, sell, inscribe, pay, swap | Done, by links into GlobalBoost Burner (`docs/BURNER.md`). Checked against the burner's source; needs one real purchase, sale and inscription clicked through from the explorer's buttons. |
| `/swap`: from any coin to BSTY, with the trust each way asks for on its label | Done (`docs/SWAP.md`). |
| Atomic swap board for BSTY against BTC, LTC and DOGE | Done: offers and answers made in the burner meet here. The burner calls its swaps a preview until one has been made on live chains. |
| SimpleSwap for the first leg (any coin, and card or bank with the fiat key) | Done behind the operator's key, tested against a stand-in. **Needs `SIMPLESWAP_API_KEY` and one small real exchange.** |
| The treasury desk: a card or any coin for BSTY from the operator's own stock | Built, off by default (`docs/SWAP.md`, section 1). Orders, payment tracking, the payout found on the chain, a desk page for the operator. No key on the server; the operator pays out by hand. **Needs the `TREASURY_` settings, a decision on the legal side, and one small real order.** |
| BSTY/USDT on Biconomy: price, order book, guided steps | Done with public data, as the optional way at the end of the page. The explorer does not trade. |
| Simple inscribe: a photo or a few words, an optional title, one button, made small on the device | Done, and the default. Every other field is under Advanced, unchanged. |
| No access log by default, a privacy page that says what is true | Done (`docs/PRIVACY.md`). An onion service is documented, not built. |
| Links to the burner, the desktop wallet and bsty-miner | Done: header, dashboard, footer, `/ecosystem`. |

## In 1.2.0

| Item | State |
| --- | --- |
| GitHub as the source of truth, copies on Bitbucket and GitLab | Mirror workflow and guide are in place (`docs/MIRRORING.md`). Needs the two tokens. |
| Video resizer with HandBrake CLI | Done (`tools/video-resizer`). |
| Image resizer from the BSTY Paper Wallet | Done (inscribe tool, in the browser). |
| Naming of the news feed's messages | Done. They are "on-chain messages" everywhere; the feature is unchanged. |
| Marketplace | Foundation done (`docs/MARKETPLACE.md`). Needs a real sale on regtest and mainnet before it is announced. |

## 1. Core explorer experience

| Item | State | Next step |
| --- | --- | --- |
| Mempool: projected blocks, fee tiers, backlog | Done since 1.0 (dashboard strip, `/mempool`, fee histogram). | A backlog-over-time chart (needs the history table under "Analytics"). |
| Search: inscription ids, numbers, addresses in both formats, blocks, transactions | Done since 1.0. | See the three rows below. |
| Search by content hash | Planned | Store a SHA-256 of each body at index time (one column, one index, a backfill like migration 2's) and accept 64-hex content hashes in `/search`. |
| Partial matches and recent history | Planned | Prefix search on titles and metaprotocols already exists in `/facets`; surface it as suggestions under the search box, and keep the last ten searches in the browser. |
| Parent and child navigation, breadcrumbs | Partly: inscription pages link parents, children, delegates and "related". | A breadcrumb line (collection › parent › item) on inscription pages and block › transaction › output crumbs on transaction pages. |
| Speed | Partly: content and previews are cached; the inscribe tool loads on demand. | `Cache-Control` and `ETag` on confirmed blocks, transactions and inscriptions (they never change after enough confirmations); skeleton rows while lists load. |
| Mobile and dark mode | Done; 1.2.0 fixes the header for the longer menu and keeps the new pages within the screen at 390 px. | A pass over the transaction page's script views on small screens. |
| Address labels (known services) | Planned | A small, reviewed JSON file of labels in the repository, shown as a badge. No third-party lookups. |
| Coin-control view | Planned | An "outputs" tab on address pages: each unspent output with its value, age and what it holds (inscriptions, runes), so people can pick coins by hand. The marketplace's coin selection already computes "holds an inscription". |
| RBF and CPFP indicators | Partly: RBF signalling is flagged. | Show replaced transactions and parent/child fee rates on mempool transactions. |
| Clearer confirmation status | Partly | One shared component: unconfirmed, 1 to 5, 6 or more, and "reorganised". |

## 2. Inscriptions and content

| Item | State | Next step |
| --- | --- | --- |
| Gallery filters: type, date, parent, delegate, reinscription, metaprotocol, traits | Done since 1.1 (`/explore`). | Add size and file-type facets, and a list view beside the grid. |
| Safe rendering | Done: HTML and SVG run in sandboxed frames without same-origin access. | A visible "runs code" notice before opening HTML full screen. |
| Larger files and batch viewing | Partly: bodies up to `MAX_CONTENT_BYTES` are kept. | Range requests for video and audio; a lightbox to step through a gallery. |
| Collections, parents, children, delegates | Partly: filters and related lists. | A collection page per parent: items, owners, floor and volume from the marketplace. |
| Ownership history | Done: every transfer is listed on the inscription page. | Mark sales in that list (the marketplace knows the price). |
| Search in content and metadata | Partly: decoded CBOR metadata, titles, categories, places and tags are indexed and filterable. | Full-text index (PostgreSQL `tsvector`) over text bodies and metadata. |
| Tokens view | Partly: BRC-20 operations and runestones are decoded and listed, without balances. | Balance accounting once a BSTY token protocol settles. Not worth building against a moving target. |

## 3. API and developers

| Item | State | Next step |
| --- | --- | --- |
| API documentation | Partly: `/docs/api` lists every endpoint, including the marketplace. | An OpenAPI 3.1 file generated from route schemas (add `@fastify/swagger`, give each route a schema), served at `/api/v1/openapi.json` with Swagger UI. Doing it from schemas keeps it from drifting. |
| Versioning | Done: everything is under `/api/v1`; ord-compatible field names are kept. | A written deprecation rule (one minor release of overlap), as done for the renamed messages endpoint. |
| WebSocket | Done: blocks, mempool and feed messages on `/api/v1/ws`. | Topics a client can subscribe to: new inscriptions, fee changes, one address, one listing. |
| Rate limits and caching headers | Partly: per-IP limit, content cached. | `RateLimit-*` response headers; immutable caching as under "Speed". |
| Bulk endpoints | Planned | `POST /inscriptions/batch` (up to 100 ids) and `POST /outputs/batch` for wallets. |
| Inscription data | Done: content, metadata, parents, children, transfers, related. | Ownership changes as a feed (`/inscriptions/transfers?since=`). |

## 4. Analytics and network

| Item | State | Next step |
| --- | --- | --- |
| Charts: hashrate, difficulty, block times, fees, inscription volume | Partly: `/stats` charts what the blocks table holds. | A daily rollup table (fees, inscriptions, sales, mempool size samples) so charts cover the whole chain cheaply. |
| Mempool size over time | Planned | Sample the mempool summary every few minutes into the rollup table. |
| Network page: peers, sync, reward schedule | Partly: sync state, supply and halving progress. | Peer count and versions from `getpeerinfo` (counts only, no addresses). |
| Reorganisation handling | Done: the indexer rolls back outputs, balances and inscription locations; marketplace listings reopen. | Show recent reorganisations on the network page. |

## 5. Reliability and ecosystem

| Item | State | Next step |
| --- | --- | --- |
| Redundant back ends | Planned | Accept several `BSTY_RPC_URL` values and fail over; the API already runs separately from the indexer (`ROLE=api`), so a second API container is a configuration change. |
| Self-hosting docs | Done: README covers Docker, the node, configuration and updates. | Link the mempool fork and ord-globalboost setups side by side. |
| Wallet integration | Mostly done in 1.3.0: the burner is opened by link for buying, selling, inscribing, paying and swapping; the GlobalBoost Wallet buys and sells from its own screens. | What the burner does not take by link yet (`docs/BURNER.md`): a mint with its words filled in, a swap offer with its coins filled in, answers posted to the board by the burner itself. QR codes on address and inscription pages. |
| Feedback and contributions | Planned | Issue templates and a short CONTRIBUTING.md on GitHub once the repository is public there. |

## Suggested order

1. The two mirror tokens, so the copies follow GitHub.
2. A real marketplace sale on mainnet from the explorer's buttons: list in the burner, **Buy in Burner** with a second one.
3. `SIMPLESWAP_API_KEY`, then one small real exchange from `/swap`.
4. One small atomic swap between two burners through the board (BSTY for LTC).
5. In the burner: post and fetch swap answers itself, and read coins from a `#/swap/new` link (`docs/BURNER.md`).
6. OpenAPI from route schemas.
7. Collection pages with floor and volume.
8. Daily rollups and the remaining charts.
9. Content-hash and full-text search.
