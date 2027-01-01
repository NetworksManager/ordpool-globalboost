<p align="center">
  <img src="frontend/public/logo-128.png" width="96" height="96" alt="GlobalBoost">
</p>

<h1 align="center">Ordpool GlobalBoost</h1>

<p align="center">
  The BSTY Ordinals explorer: blocks, transactions, every address type, the live mempool,
  and every inscription on the GlobalBoost chain.<br>
  <strong>https://ordpool.globalboost.ai</strong>
</p>

![Dashboard](docs/screenshots/dashboard.png)

Ordpool GlobalBoost is a self-hosted block explorer for GlobalBoost (BSTY), in the spirit of
mempool.space and its Ordinals edition ordpool.space. It reads the chain from your own
GlobalBoost Core node, indexes it into PostgreSQL, and serves a fast web interface and a
public REST and WebSocket API.

## Features

**Explorer**
- Blocks, transactions and addresses, with inputs, outputs, scripts (ASM), witness data and spend links.
- All address types the GlobalBoost Core wallet makes: Legacy (P2PKH), P2SH-SegWit, SegWit (P2WPKH and P2WSH)
  and Taproot (P2TR), plus bare public keys (P2PK) from early blocks.
- Address pages with balance, received and sent totals, full history, UTXOs (with coinbase maturity) and unconfirmed activity.
- Search by txid, block height or hash, address, inscription id, inscription number (`#123`), ord-globalboost number (`-611`, `ord 611`),
  boost number, boost in decimal notation (`height.offset`), rune name, or any words (opens Explore with that text).
- GlobalBoost's wording throughout: the smallest unit of BSTY is a **boost** (1 BSTY = 100,000,000 boosts) and fee rates are in
  boost/vB, as in the GlobalBoost Wallet. API field names that come from ord keep ord's spelling (`sat`, `satInfo`, `satpoint`,
  `firstSat`, `/r/sat/`) so the wallet and other ord tools keep working. There are deliberately no `boost` twins of these
  fields: the wallet reads `sat` under the alias `boost`, and a response carrying both names would fail there.

**Live mempool**
- Projected next blocks colored by fee rate, recommended fees, a fee-rate histogram and the latest unconfirmed transactions.
- Pushed to the browser over a WebSocket, with automatic fallback to polling.

**Ordinals**
- Inscriptions are detected in every taproot script-path spend using ord's envelope format
  (content type, pointer, parents, metadata, metaprotocol, content encoding, delegate, rune).
- Their location is tracked through every transfer with ord's first-in-first-out rules,
  including inscriptions paid away as fees (they land in the next coinbase).
- Boost numbers and rarity follow GlobalBoost's own block subsidy (347 BSTY per block below height 17,291, then 50 BSTY halving every 240,000 blocks).
- Inscriptions in the mempool are shown and previewed before they confirm.
- **Explore**: combine any filters (category, place, tag or trait, metaprotocol, title, text, content type, owner, parent,
  delegate, ord charm, metadata date range, inscription date range, block range) with facet counts beside the results.
  Every field on an inscription page is a link into this view, and the address bar is always a shareable link.
- **Inscription pages** show every indexed field: decoded metadata (title, date, categories, places, tags), ord number and charms
  (with the curse reason), boost and boost point, output value, genesis fee and transaction, the Ethereum teleburn address,
  parents, children, delegates, and history. Tabs show the rendered content, the raw content, the metadata as JSON, the events
  of news inscriptions, and the full API response. Related inscriptions (same metaprotocol and family, category, owner, parent,
  delegate, transaction) and previous/next news links are underneath. Unconfirmed reveals get a waiting page that fills in when
  the block arrives.
- **Live news feed** (`/news`): “Today's Major Events” inscriptions from the Google News RSS flow and on-chain messages, shown
  when they enter the mempool and again when they confirm (WebSocket, with polling as a fallback). Filter by category, place,
  text and date, sort by chain order or news date, read by day or as a flat list of events, preview each page in a sandbox.
  News inscriptions are recognised by their metaprotocol, their metadata title, or a dated list of events on an HTML page.
- **Inscribe tool** (`/inscribe`). *Simple*, the default, is a short form: take or choose a photo, or write a few words, add a title, paste an
  address. Pictures are made small in the browser, which also leaves out what the camera wrote into them, and the fee is the
  recommended one. *Advanced* has forms for every field inscription pages show (text, HTML, JSON, images or any file, delegate,
  event-style metadata like the news inscriptions, simple fields, collection traits or raw JSON, metaprotocol, parent), a live
  preview, the metadata's CBOR size, the fee in boosts, and warnings for ord-globalboost curses. Finish directly in the browser
  (a one-time Taproot key that never leaves the page, a recovery file to download before paying, a commit address watched for
  the payment and payable from the burner with one button, and a reveal signed and broadcast from the page, or a key-path sweep
  back), in GlobalBoost Burner, or in the GlobalBoost Wallet (fields to copy, content and draft to download). It writes
  inscriptions only: on-chain messages are reserved for the news flow. “Inscribe similar” on any inscription page opens it prefilled.
- **Marketplace** (`/market`): sell and buy inscriptions wallet to wallet. A seller signs an offer in their own wallet, a
  buyer completes it and pays the seller in the same transaction, and the explorer checks every offer against the chain. It
  never holds keys or coins. Every listing has a **Buy in Burner** button and every inscription opens in the burner to be
  sold, so neither side needs a console; the console steps are still there. See [docs/MARKETPLACE.md](docs/MARKETPLACE.md).
- **Media tools for inscribing**: an image resizer in the inscribe page (in the browser, from the BSTY Paper Wallet), and a
  video resizer built on HandBrake CLI that runs on your own computer
  ([tools/video-resizer](tools/video-resizer/README.md)).
- **Ecosystem links** in the header menu, the dashboard, the footer of every page and `/ecosystem`: globalboost.ai, globalboo.st,
  GlobalBoost Burner, the GlobalBoost Wallet (with its node, miner and Tor) and its downloads, bsty-miner, the paper wallet,
  Boostr, GlobalBoost Studio, ordinals.globalboost.info, the classic explorer and inscriber, developer docs and the source
  repositories.
- Safe content viewer: content is served with `nosniff` and a sandboxing Content Security Policy, HTML runs only in
  `<iframe sandbox="allow-scripts">`, SVG only as an image, and text through a script-free preview page.
- ord-compatible recursive endpoints (`/r/blockheight`, `/r/blockhash`, `/r/inscription/:id`, `/r/children/:id`, ...), so recursive inscriptions work.

**A wallet in one click, and a way to BSTY**
- **GlobalBoost Burner** ([burner.globalboost.ai](https://burner.globalboost.ai)) is the explorer's wallet: a key made in the
  browser, nothing to install. "Create a burner wallet" is in the header and on the dashboard, and the market, inscription,
  inscribe and swap pages open the burner on the right screen with the listing, the inscription, or the address and amount
  filled in. The hand-offs are links into a separate tab; no key and no coin passes through the explorer.
  See [docs/BURNER.md](docs/BURNER.md).
- **Get BSTY** (`/swap`), from a card or any coin, each way labelled with whom it asks you to trust:
  the **treasury desk** (off until the operator sets it up), where the operator sells BSTY from its own stock to people who pay
  with a card or a coin, fills their burner wallet, and says plainly that the buyer pays first;
  **trustless** atomic swaps between BSTY and BTC, LTC or DOGE in the burner, with the explorer as the notice board for offers;
  **third party** swaps of any other coin (and card or bank payments) through SimpleSwap, behind the operator's affiliate keys.
  The BSTY/USDT market of the **exchange** Biconomy is there as an optional way, folded away at the end. A finder puts the ways
  in order for what you have. The operator's side of the desk is `/desk`. See [docs/SWAP.md](docs/SWAP.md).
- **Privacy** (`/privacy`): what the explorer sees and keeps, said in plain words from what the server reports about this
  installation. No access log unless the operator turns one on. See [docs/PRIVACY.md](docs/PRIVACY.md).

**Tokens (detection)**
- BRC-20 style deploy, mint and transfer inscriptions are recognized and listed per ticker.
- Runestones are decoded (etchings with name, spacers, symbol, divisibility, premine and terms; mints; edicts; cenotaphs).
- Balances for these tokens are not computed. The UI says so.

**Network stats**
- Height, difficulty, hashrate, average block time, issued supply, next halving, Taproot and SegWit status.
- Charts for hashrate, difficulty, transactions, inscriptions, block size and fees; a rich list.

| | |
|---|---|
| ![Inscriptions](docs/screenshots/inscriptions.png) | ![Inscription](docs/screenshots/inscription.png) |
| ![Transaction](docs/screenshots/transaction.png) | ![Address](docs/screenshots/address.png) |
| ![Mempool](docs/screenshots/mempool.png) | ![Mobile](docs/screenshots/mobile.png) |

## How it fits together

```
 globalboostd (your node)
        │  JSON-RPC (cookie or user/password)
        ▼
 ┌──────────────────────────── backend (Node.js, TypeScript) ────────────────────────────┐
 │  indexer: blocks → PostgreSQL (txs, outputs, balances, inscriptions, runestones)      │
 │  mempool monitor: projected blocks, fees, unconfirmed activity                        │
 │  API: /api/v1/* REST, /api/v1/ws WebSocket, /content, /preview, /r/* recursion        │
 │  swap: the board in PostgreSQL; requests passed on to SimpleSwap and Biconomy ────────┼──▶ api.simpleswap.io
 └───────────────────────────────────────────────────────────────────────────────────────┘    api.biconomy.com
        ▲
        │  reverse proxy
 web (Caddy): serves the React front end and gets HTTPS certificates automatically
        ▲
        │  links that open in a new tab (nothing else)
 GlobalBoost Burner (burner.globalboost.ai): the wallet, in the visitor's browser
```

| Folder | What it is |
|---|---|
| `backend/` | Indexer, API and content server (Fastify, PostgreSQL) |
| `frontend/` | Web interface (React, Vite), dark navy and red GlobalBoost theme |
| `deploy/` | Caddyfile, example `globalboost.conf`, optional node image |
| `scripts/regtest/` | Tools that create test inscriptions on a regtest node and verify the index |
| `scripts/dev/` | Stand-ins for SimpleSwap and Biconomy, for working on `/swap` without keys |
| `tools/video-resizer/` | Shrinks videos for inscribing with HandBrake CLI (needs `HandBrakeCLI`, no npm packages) |
| `docs/` | Marketplace design, the burner hand-offs, getting BSTY, privacy, mirroring guide, roadmap |
| `.github/workflows/` | Tests and builds on GitHub Actions, container images, the mirror to Bitbucket and GitLab, optional GitHub Pages |
| `bitbucket-pipelines.yml` | The same tests on the Bitbucket copy, and its deploy step |

## Requirements

- A **GlobalBoost Core node** (25.x) that is fully synced, **not pruned**, and has RPC enabled.
  `txindex=1` is optional but recommended. Inscriptions need **Taproot**; the explorer shows
  whether Taproot is active on the stats page (`globalboost-cli getdeploymentinfo` tells you too).
- A Linux server with **Docker** and the Docker Compose plugin. 2 or more CPU cores and 4 GB of RAM
  are comfortable. Plan disk for the node plus the PostgreSQL index, which is several times the size of
  the node's `blocks` folder.
- For HTTPS: a DNS record for `ordpool.globalboost.ai` pointing at the server, and ports 80 and 443 open.

## Deploy to ordpool.globalboost.ai

### 1. Point the subdomain at your server

At the DNS provider for `globalboost.ai`, add:

| Type | Name | Value |
|---|---|---|
| A | `ordpool` | the server's IPv4 address |
| AAAA | `ordpool` | the server's IPv6 address (only if it has one) |

If the domain uses Cloudflare, set the record to **DNS only** (grey cloud) for the first start so Caddy can
get its certificate. You can switch the proxy on afterwards with SSL mode **Full (strict)**.
Check with `dig +short ordpool.globalboost.ai` before continuing.

### 2. Prepare the node

Add the settings from [`deploy/globalboost.conf.example`](deploy/globalboost.conf.example) to
`~/.globalboost/globalboost.conf` on the machine that runs `globalboostd`:

```ini
server=1
prune=0
txindex=1
rpcauth=ordpool:<salt>$<hash>
rpcbind=127.0.0.1
rpcbind=172.17.0.1
rpcallowip=127.0.0.1
rpcallowip=172.16.0.0/12
rpcthreads=8
```

Create the `rpcauth` line with `python3 share/rpcauth/rpcauth.py ordpool` from the GlobalBoost-Y source
and keep the password it prints. Restart the node. The `172.17.0.1` / `172.16.0.0/12` lines let the Docker
containers on the same server reach RPC; never open the RPC port to the internet.

No node yet? The compose file has an optional node service that builds GlobalBoost Core from source
(see [Run a node in the same stack](#run-a-node-in-the-same-stack)).

### 3. Configure and start the explorer

```bash
git clone https://github.com/NetworksManager/ordpool-globalboost.git
cd ordpool-globalboost
cp .env.example .env
nano .env     # set SITE_ADDRESS, BSTY_RPC_*, POSTGRES_PASSWORD
docker compose up -d --build
docker compose logs -f api
```

The minimum `.env` for a node on the same server:

```ini
SITE_ADDRESS=ordpool.globalboost.ai
PUBLIC_URL=https://ordpool.globalboost.ai
BSTY_RPC_URL=http://host.docker.internal:8225
BSTY_RPC_USER=ordpool
BSTY_RPC_PASSWORD=<the password rpcauth.py printed>
POSTGRES_PASSWORD=<a long random password>
```

On the first start the indexer reads the whole chain. Progress appears in the logs
(`indexed batch height=... node=...`) and as a banner on the site; pages fill in as it goes.
When it catches up, new blocks are indexed within a second of the node accepting them.

Open https://ordpool.globalboost.ai. Caddy gets and renews the certificate on its own.

### Updating

```bash
git pull
docker compose up -d --build
```

Database changes are applied automatically at start. To rebuild the index from scratch:
`docker compose down`, `docker volume rm ordpool-globalboost_pgdata`, `docker compose up -d`.

### Images

`docker compose up -d --build` builds the API and web images on the server itself, so no registry is
needed. They are tagged `ordpool-globalboost-api` and `ordpool-globalboost-web` (`API_IMAGE` and
`WEB_IMAGE` in `.env`). If you publish images to a registry of your own, put their names there and use
`docker compose pull && docker compose up -d` instead.

### Where the code lives

GitHub is the source of truth: <https://github.com/NetworksManager/ordpool-globalboost>. Bitbucket
(`bitbucket.org/globalboost/ordpool-globalboost`) and GitLab (`gitlab.com/globalboost-group/ordpool-globalboost`)
are copies that a GitHub Actions workflow keeps in step. Push to GitHub only. Setup is in
[docs/MIRRORING.md](docs/MIRRORING.md).

### Deploying from the Bitbucket copy

`bitbucket-pipelines.yml` tests and builds every pull request and every push to `main`. After a push to
`main`, press **Run** on the **Deploy to the server** step in Pipelines (or run **custom: deploy**). It
connects to the server over SSH and runs `git pull --ff-only` and `docker compose up -d --build api web`.
Set it up once:

1. **Repository settings → Pipelines → SSH keys**: generate a key pair, add the public key to
   `~/.ssh/authorized_keys` of a user on the server that can run docker, and fetch the server's host key
   under **Known hosts**.
2. **Repository settings → Repository variables**:

| Variable | Value |
|---|---|
| `DEPLOY_HOST` | server address |
| `DEPLOY_USER` | the SSH user from step 1 |
| `DEPLOY_PATH` | folder of the clone on the server (default `~/ordpool-globalboost`) |
| `DEPLOY_PORT` | SSH port (default 22) |

Without `DEPLOY_HOST` the step does nothing. The clone on the server must pull from this Bitbucket
repository (`git remote set-url origin https://bitbucket.org/globalboost/ordpool-globalboost.git`).
It receives every commit from GitHub a few seconds after it lands there.

`.github/workflows/deploy.yml` is the GitHub Actions version. It pulls the images that GitHub CI
publishes to ghcr.io instead of building them, so set `API_IMAGE` and `WEB_IMAGE` to those names if you
use it, and give it the key as the `DEPLOY_SSH_KEY` secret.

### GitHub Pages (front end only)

GitHub Pages can only host static files, so it cannot run the indexer or the API. If you want the
interface on Pages anyway, run the backend on a server as above and use
`.github/workflows/pages.yml`: set the repository variables `PAGES_API_BASE` (for example
`https://ordpool.globalboost.ai`) and `PAGES_BASE_PATH` (`/` with a custom domain, or `/<repo>/`),
choose **GitHub Actions** as the Pages source, and run the workflow. Keep `CORS_ORIGINS` on the server
set to allow the Pages address. For `ordpool.globalboost.ai` itself, the Docker deployment above is the
simpler and complete option.

### Run a node in the same stack

```ini
# .env
BSTY_RPC_URL=http://globalboostd:8225
BSTY_RPC_COOKIE_FILE=/bsty/.cookie
BSTY_DATADIR=bstydata
```

```bash
docker compose --profile node up -d --build
```

This builds `globalboostd` from the GlobalBoost-Y repository (branch set by `GLOBALBOOST_REF`, default `25.x`),
shares its data volume with the API read-only, and authenticates with the node's cookie file. The first
build takes a while, and the node must sync before the explorer has anything to show.

## Configuration

All settings are environment variables (see [`.env.example`](.env.example) for every one with comments).

| Variable | Default | Meaning |
|---|---|---|
| `SITE_ADDRESS` | `:80` | Domain for automatic HTTPS, or `:80` for plain HTTP |
| `BSTY_RPC_URL` | `http://127.0.0.1:8225` | Node RPC address (mainnet port 8225) |
| `BSTY_RPC_USER` / `BSTY_RPC_PASSWORD` | | RPC credentials |
| `BSTY_RPC_COOKIE_FILE` | | Use the node's `.cookie` file instead (re-read automatically when the node restarts) |
| `DATABASE_URL` | set by compose | PostgreSQL connection string |
| `ROLE` | `all` | `all`, or run `indexer` and `api` as separate containers |
| `CORS_ORIGINS` | `*` | Origins allowed to call the API from browsers |
| `API_RATE_LIMIT_PER_MINUTE` | `600` | Per-IP limit for `/api` (content is not limited) |
| `INDEXER_BATCH_BLOCKS` / `INDEXER_BATCH_TXS` | `25` / `5000` | Catch-up batch size |
| `INSCRIPTION_START_HEIGHT` | `0` | Skip envelope scanning below this height |
| `MAX_CONTENT_BYTES` | `4000000` | Largest inscription body stored |
| `SAT_TRACE_MAX_HOPS` | `25000` | Limit for computing a sat number on demand |
| `MEMPOOL_POLL_MS` | `3000` | Mempool refresh interval |
| `ORD_JUBILEE_HEIGHT` | per network | Height from which ord's curses no longer make numbers negative (mainnet 824,544) |
| `MARKET_ENABLED` | `true` | The marketplace API |
| `BURNER_URL` | `https://burner.globalboost.ai/` | The burner wallet the buttons open ([docs/BURNER.md](docs/BURNER.md)) |
| `SIMPLESWAP_API_KEY` | | Affiliate key from partners.simpleswap.io. Empty: SimpleSwap is off on `/swap`. Stays on the server |
| `SIMPLESWAP_FIAT_API_KEY` | | Key for card and bank exchanges: type Fiat or All types (optional) |
| `SIMPLESWAP_FORWARD_CLIENT_IP` | `false` | Tell SimpleSwap the visitor's internet address |
| `TREASURY_ENABLED` | `false` | The treasury desk on `/swap` and `/desk`: selling BSTY from your own wallet. Opens only with the next three set. Read [docs/SWAP.md](docs/SWAP.md) first |
| `TREASURY_INTAKE_ADDRESS` / `TREASURY_RATE` / `TREASURY_ADMIN_TOKEN` | | Your receiving address for the intake coin, BSTY given per intake coin, and the token that opens `/desk` (24 characters or more) |
| `TREASURY_INTAKE` / `TREASURY_MIN` / `TREASURY_MAX` / `TREASURY_PAYOUT_HOURS` / `TREASURY_CONTACT` / `TREASURY_NAME` | `ltc:ltc` / / / `24` / / `GlobalBoost` | The coin the desk is paid in, order limits in that coin, the promise and contact shown to buyers, who runs it |
| `TREASURY_OPEN` / `TREASURY_CARD` | `true` / `true` | `false` stops new orders for now / takes coins only |
| `BICONOMY_ENABLED` / `BICONOMY_SYMBOL` / `BICONOMY_TRADE_URL` | `true` / `BSTY_USDT` / Biconomy's page | The optional exchange part of `/swap`. Public prices only, no key |
| `SWAP_BOARD_ENABLED` / `SWAP_BOARD_MAX_OPEN` | `true` / `500` | The atomic swap notice board |
| `ACCESS_LOG` | `discard` | Whether the web server logs visits: `discard`, `stdout` or `file /data/access.log` ([docs/PRIVACY.md](docs/PRIVACY.md)) |
| `ONION_URL` | | The explorer's onion address, if you run one |

### Keys and outside services

| Service | What for | Key | Where it is used |
| --- | --- | --- | --- |
| Your GlobalBoost Core node | The chain | RPC user and password, or the cookie file | Backend only |
| [SimpleSwap](https://simpleswap.io) API v3 | Swapping any coin to LTC, BTC, DOGE or USDT on `/swap` | `SIMPLESWAP_API_KEY` (and `SIMPLESWAP_FIAT_API_KEY` for card and bank), made by the site owner at [partners.simpleswap.io](https://partners.simpleswap.io) under **API** | Backend only. Optional |
| [Biconomy](https://www.biconomy.com) public market data | The BSTY/USDT price and order book on `/swap` | None | Backend only. Optional |
| [GlobalBoost Burner](https://burner.globalboost.ai) | The wallet the pages open | None | Links in the browser |

The explorer works without any of the optional ones: the part of `/swap` that needs a missing key says that it is not set up.
The server has to be able to reach `api.simpleswap.io` and `api.biconomy.com` over HTTPS for those two parts.

Front-end build variables (only needed when the UI is hosted apart from the API):
`VITE_API_BASE`, `VITE_CONTENT_BASE`, `VITE_BASE_PATH`.

## Local development

You need Node.js 20 or newer, PostgreSQL 14 or newer, and a GlobalBoost node. A regtest node is the
quickest way to get inscriptions to look at.

```bash
# 1. A regtest node
mkdir -p ~/bsty-regtest
cat > ~/bsty-regtest/globalboost.conf <<'EOF'
regtest=1
server=1
txindex=1
fallbackfee=0.0002
[regtest]
rpcuser=ordpool
rpcpassword=testpass
rpcport=18443
EOF
globalboostd -datadir=$HOME/bsty-regtest -daemon

# 2. A database
createdb ordpool

# 3. Test data: coins on all four address types, inscriptions of many kinds,
#    a transfer, an inscription lost to fees, a runestone, unconfirmed transactions
cd scripts/regtest && npm install && RPC_URL=http://127.0.0.1:18443 npx tsx seed.ts && cd ../..
#    News feed data: the Dec 14 2026 news inscription, a second day, curses, a child, a delegate,
#    a reinscription, on-chain messages, and unconfirmed items for the live feed
cd scripts/regtest && RPC_URL=http://127.0.0.1:18443 node news.mjs all && cd ../..

# 4. Backend (indexer + API on port 3000)
cd backend && npm install
BSTY_RPC_URL=http://127.0.0.1:18443 BSTY_RPC_USER=ordpool BSTY_RPC_PASSWORD=testpass \
DATABASE_URL=postgres://localhost/ordpool ORD_JUBILEE_HEIGHT=100000 npm run dev

# 5. Front end (http://localhost:5173, proxies the API to port 3000)
cd frontend && npm install && npm run dev
```

To work on `/swap` without an API key, run the stand-in for SimpleSwap and Biconomy and point the backend at it
(made-up currencies and prices; exchanges move from waiting to finished by themselves):

```bash
node scripts/dev/swap-standin.mjs   # http://127.0.0.1:3900
# add to the backend command in step 4:
#   SIMPLESWAP_API_URL=http://127.0.0.1:3900 SIMPLESWAP_API_KEY=standin-key \
#   SIMPLESWAP_FIAT_API_KEY=standin-fiat-key BICONOMY_API_URL=http://127.0.0.1:3900
```

Tests:

```bash
cd backend && npm test              # parsers, CBOR metadata, news detection, ord curses and charms, teleburn, on-chain messages,
                                    # the swap board against offers made by the burner, SimpleSwap and Biconomy against stand-ins
cd frontend && npm test             # image resizer plan and size budget, video command, burner links, swap helpers
cd tools/video-resizer && npm test  # HandBrake settings, bitrate and picture-size plan (no HandBrake needed)
# Marketplace and swap board API against a real PostgreSQL (the database is wiped):
cd backend && TEST_DATABASE_URL=postgres://ordpool:ordpool@127.0.0.1:5432/ordpool_test npm test
python3 scripts/regtest/verify.py   # replays the chain with full sat ranges and checks every inscription
```

## Ordinals rules used

The explorer follows ord where GlobalBoost allows it:

- Envelopes are read from the tapscript of each input (`OP_FALSE OP_IF "ord" ... OP_ENDIF`); tags may be pushes or
  `OP_1`..`OP_16`; a malformed script carries no envelopes. Inscription ids are `<txid>i<n>`, counted across all inputs.
- A new inscription sits on the first sat of the input that reveals it, or at its `pointer` when that is inside the outputs.
- Sats move first in, first out. Sats beyond the outputs are fees and go to the coinbase after the subsidy, in transaction order;
  if the coinbase does not claim them, the inscription is shown as lost.
- Inscriptions are numbered 0, 1, 2, ... in chain order. Each also gets the number ord-globalboost gives it: ord's curses are
  applied in ord's order (unrecognized even field, duplicate field, incomplete field, not in the first input, not at offset
  zero, pointer, pushnum, reinscription), and before the jubilee height (824,544 on mainnet) cursed inscriptions count down
  from -1. ord counts any repeated tag as a duplicate field, so metadata over 520 bytes (split across pushes) or more than one
  parent is cursed there; Ordpool reads such inscriptions normally. Charms (cursed, vindicated, reinscription, unbound, lost,
  burned, coin, palindrome, nineball and the rarities) follow ord. `ORD_JUBILEE_HEIGHT` overrides the jubilee for test networks.
- Metadata (CBOR) is decoded to JSON when an inscription is indexed; older rows are decoded once at start after an upgrade.
- Boost (sat) numbers are not kept in a full sat-range index. They are computed when needed by tracing backwards through inputs to the
  coinbase that created the sat, then cached.

## Security notes

- The API never needs wallet access; give the node an RPC user that the explorer alone uses. Its one write,
  `POST /api/v1/tx`, relays an already signed transaction to the node (`sendrawtransaction`, with the node's default maximum
  fee rate) and is rate limited separately.
- The inscribe tool's keys are made in the browser, kept in memory only (never in local storage or sent to the server), and
  written only to the recovery file the user downloads.
- The marketplace stores seller-signed offers and nothing else of value: no keys, no coins. Its writes are the offers
  themselves (verified against the indexed output and the owner's signature before they are stored), delisting with a
  per-listing code (only its hash is kept), and `POST /api/v1/market/broadcast`, which relays a signed transaction like
  `/tx` does. What buyers and sellers still have to trust is in [docs/MARKETPLACE.md](docs/MARKETPLACE.md).
- Getting BSTY (`/swap`) adds no key and no coin to the server. The swap board stores offer and answer texts from the burner
  (public keys and amounts, verified before they are stored) and hashes of manage codes. The SimpleSwap affiliate key is read
  from the environment, sent only to SimpleSwap in a header, and never part of a response or a log line; what people type is
  checked before it is passed on, and creating an exchange is rate limited. Biconomy is only asked for public prices. The
  treasury desk, when the operator runs one, adds orders (an address, amounts, an exchange id) and a token that opens the desk
  page: still no key and no coin, because the operator pays out from a wallet of its own and the explorer finds the payment on
  the chain. What
  each way asks visitors to trust is in [docs/SWAP.md](docs/SWAP.md).
- GlobalBoost Burner is opened by link in a tab of its own. The explorer cannot read its storage, and a link is only built
  from values that are what they should be (an inscription id, a listing number, an address).
- The web server keeps no access log unless `ACCESS_LOG` is set ([docs/PRIVACY.md](docs/PRIVACY.md)).
- The image resizer runs in the browser and the video resizer on the user's computer. Neither sends media to the server.
- Inscription content is untrusted. It is served with `X-Content-Type-Options: nosniff` and
  `Content-Security-Policy: ... sandbox allow-scripts`, so HTML or SVG opened directly runs in an opaque origin. The interface
  embeds HTML only in sandboxed iframes without same-origin access.
- The site itself is served with a strict Content Security Policy and `frame-ancestors 'self'`. Pages can only contact this
  server, which is why SimpleSwap and Biconomy are reached through the backend.
- `/api` is rate limited per IP; put the site behind Cloudflare if you expect heavy traffic.

## License

MIT. See [LICENSE](LICENSE).

---

<p align="center">
  <a href="https://globalboo.st">globalboo.st</a> ·
  <a href="https://globalboost.ai">globalboost.ai</a><br>
  Ownership · Liberty · Privacy
</p>
