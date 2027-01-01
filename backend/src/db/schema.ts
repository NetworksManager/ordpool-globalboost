/**
 * Database migrations. Each entry runs once, in order, inside a transaction.
 * Append new migrations to the end; never edit one that has shipped.
 */
export const migrations: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
CREATE TABLE meta (
  key   text PRIMARY KEY,
  value text NOT NULL
);

CREATE TABLE blocks (
  height            integer PRIMARY KEY,
  hash              text NOT NULL UNIQUE,
  prev_hash         text,
  time              bigint NOT NULL,
  median_time       bigint NOT NULL,
  version           integer NOT NULL,
  bits              text NOT NULL,
  nonce             bigint NOT NULL,
  difficulty        double precision NOT NULL,
  chainwork         text NOT NULL,
  merkle_root       text NOT NULL,
  size              integer NOT NULL,
  stripped_size     integer NOT NULL,
  weight            integer NOT NULL,
  tx_count          integer NOT NULL,
  subsidy           bigint NOT NULL,
  fees              bigint NOT NULL,
  reward            bigint NOT NULL,
  total_out         bigint NOT NULL,
  first_sat         bigint NOT NULL,
  coinbase_hex      text NOT NULL,
  coinbase_tag      text NOT NULL,
  min_fee_rate      double precision,
  median_fee_rate   double precision,
  max_fee_rate      double precision,
  inscription_count integer NOT NULL DEFAULT 0,
  runestone_count   integer NOT NULL DEFAULT 0
);
CREATE INDEX blocks_time ON blocks (time);
CREATE INDEX blocks_first_sat ON blocks (first_sat);

CREATE TABLE txs (
  txid         text PRIMARY KEY,
  block_height integer NOT NULL,
  block_index  integer NOT NULL,
  version      integer NOT NULL,
  locktime     bigint NOT NULL,
  size         integer NOT NULL,
  vsize        integer NOT NULL,
  weight       integer NOT NULL,
  fee          bigint NOT NULL,
  input_count  integer NOT NULL,
  output_count integer NOT NULL,
  total_in     bigint NOT NULL,
  total_out    bigint NOT NULL,
  is_coinbase  boolean NOT NULL,
  -- bit flags: 1 inscription, 2 runestone, 4 message (data output), 8 segwit, 16 taproot spend, 32 RBF signaled
  flags        integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX txs_position ON txs (block_height, block_index);

CREATE TABLE outputs (
  txid         text NOT NULL,
  vout         integer NOT NULL,
  block_height integer NOT NULL,
  value        bigint NOT NULL,
  script_type  text NOT NULL,
  address      text,
  script_hex   text NOT NULL,
  spent_txid   text,
  spent_vin    integer,
  spent_height integer,
  PRIMARY KEY (txid, vout)
);
CREATE INDEX outputs_address_unspent ON outputs (address, block_height DESC) WHERE spent_txid IS NULL AND address IS NOT NULL;
CREATE INDEX outputs_spent_txid ON outputs (spent_txid) WHERE spent_txid IS NOT NULL;
CREATE INDEX outputs_block_height ON outputs (block_height);
CREATE INDEX outputs_spent_height ON outputs (spent_height) WHERE spent_height IS NOT NULL;

CREATE TABLE addresses (
  address      text PRIMARY KEY,
  script_type  text NOT NULL,
  received     bigint NOT NULL DEFAULT 0,
  sent         bigint NOT NULL DEFAULT 0,
  tx_count     integer NOT NULL DEFAULT 0,
  first_height integer NOT NULL,
  last_height  integer NOT NULL
);
CREATE INDEX addresses_balance ON addresses ((received - sent) DESC);

CREATE TABLE address_txs (
  address      text NOT NULL,
  block_height integer NOT NULL,
  block_index  integer NOT NULL,
  txid         text NOT NULL,
  received     bigint NOT NULL,
  sent         bigint NOT NULL,
  PRIMARY KEY (address, block_height, block_index)
);
CREATE INDEX address_txs_height ON address_txs (block_height);

CREATE TABLE inscriptions (
  id                text PRIMARY KEY,
  number            integer NOT NULL UNIQUE,
  genesis_txid      text NOT NULL,
  genesis_height    integer NOT NULL,
  genesis_index     integer NOT NULL,
  genesis_time      bigint NOT NULL,
  genesis_fee       bigint NOT NULL,
  input_index       integer NOT NULL,
  content_type      text,
  content_encoding  text,
  content_length    integer NOT NULL DEFAULT 0,
  content_kind      text NOT NULL,
  body              bytea,
  body_truncated    boolean NOT NULL DEFAULT false,
  metaprotocol      text,
  metadata          bytea,
  parents           text[] NOT NULL DEFAULT '{}',
  delegate          text,
  pointer           numeric,
  rune              text,
  flags             text[] NOT NULL DEFAULT '{}',
  brc20             jsonb,
  location_txid     text,
  location_vout     integer,
  location_offset   bigint,
  location_height   integer NOT NULL,
  address           text,
  output_value      bigint,
  lost              boolean NOT NULL DEFAULT false,
  sat               bigint,
  transfer_count    integer NOT NULL DEFAULT 0
);
CREATE INDEX inscriptions_location ON inscriptions (location_txid, location_vout);
CREATE INDEX inscriptions_address ON inscriptions (address, number DESC);
CREATE INDEX inscriptions_genesis ON inscriptions (genesis_height);
CREATE INDEX inscriptions_genesis_txid ON inscriptions (genesis_txid);
CREATE INDEX inscriptions_kind ON inscriptions (content_kind, number DESC);
CREATE INDEX inscriptions_parents ON inscriptions USING gin (parents);
CREATE INDEX inscriptions_brc20_tick ON inscriptions ((brc20->>'tick')) WHERE brc20 IS NOT NULL;
CREATE INDEX inscriptions_sat ON inscriptions (sat) WHERE sat IS NOT NULL;

CREATE TABLE inscription_transfers (
  seq            bigserial PRIMARY KEY,
  inscription_id text NOT NULL,
  txid           text,
  block_height   integer NOT NULL,
  block_index    integer NOT NULL,
  vout           integer,
  "offset"       bigint,
  address        text,
  value          bigint,
  lost           boolean NOT NULL DEFAULT false
);
CREATE INDEX inscription_transfers_id ON inscription_transfers (inscription_id, seq);
CREATE INDEX inscription_transfers_height ON inscription_transfers (block_height);

CREATE TABLE runestones (
  txid         text PRIMARY KEY,
  block_height integer NOT NULL,
  block_index  integer NOT NULL,
  cenotaph     boolean NOT NULL,
  rune         text,
  spaced_rune  text,
  symbol       text,
  is_etching   boolean NOT NULL,
  data         jsonb NOT NULL
);
CREATE INDEX runestones_height ON runestones (block_height DESC, block_index DESC);
CREATE INDEX runestones_rune ON runestones (rune) WHERE rune IS NOT NULL;
`,
  },
  {
    version: 2,
    name: 'decoded metadata, news, curses and message feed',
    sql: `
ALTER TABLE inscriptions
  ADD COLUMN meta_json        jsonb,
  ADD COLUMN meta_error       text,
  ADD COLUMN title            text,
  ADD COLUMN event_date       date,
  ADD COLUMN categories       text[] NOT NULL DEFAULT '{}',
  ADD COLUMN locations        text[] NOT NULL DEFAULT '{}',
  ADD COLUMN tags             text[] NOT NULL DEFAULT '{}',
  ADD COLUMN is_news          boolean NOT NULL DEFAULT false,
  ADD COLUMN derived_version  smallint NOT NULL DEFAULT 0,
  ADD COLUMN curse            text,
  ADD COLUMN reinscription    boolean NOT NULL DEFAULT false,
  ADD COLUMN ord_number       bigint;
CREATE INDEX inscriptions_derived_pending ON inscriptions (number) WHERE derived_version = 0;
CREATE INDEX inscriptions_ord_pending ON inscriptions (number) WHERE ord_number IS NULL;
CREATE UNIQUE INDEX inscriptions_ord_number ON inscriptions (ord_number) WHERE ord_number IS NOT NULL;
CREATE INDEX inscriptions_news ON inscriptions (number DESC) WHERE is_news;
CREATE INDEX inscriptions_categories ON inscriptions USING gin (categories);
CREATE INDEX inscriptions_locations ON inscriptions USING gin (locations);
CREATE INDEX inscriptions_tags ON inscriptions USING gin (tags);
CREATE INDEX inscriptions_metaprotocol ON inscriptions (metaprotocol, number DESC) WHERE metaprotocol IS NOT NULL;
CREATE INDEX inscriptions_title ON inscriptions (lower(title), number DESC) WHERE title IS NOT NULL;
CREATE INDEX inscriptions_event_date ON inscriptions (event_date, number DESC) WHERE event_date IS NOT NULL;
CREATE INDEX inscriptions_content_type ON inscriptions (content_type, number DESC);
CREATE INDEX inscriptions_genesis_time ON inscriptions (genesis_time);
CREATE INDEX inscriptions_delegate ON inscriptions (delegate) WHERE delegate IS NOT NULL;
CREATE INDEX inscriptions_curse ON inscriptions (number DESC) WHERE curse IS NOT NULL;
CREATE INDEX inscription_transfers_outpoint ON inscription_transfers (txid, vout) WHERE txid IS NOT NULL;
-- On-chain messages for the live feed: not segwit witness commitments (every coinbase has one) and not runestones.
CREATE INDEX outputs_messages ON outputs (block_height DESC, txid, vout)
  WHERE script_type = 'nulldata' AND script_hex NOT LIKE '6a24aa21a9ed%' AND script_hex NOT LIKE '6a5d%';
`,
  },
  {
    version: 3,
    name: 'marketplace listings',
    sql: `
-- A listing is a seller-signed offer (PSBT) for the output that holds an inscription.
-- status: active, sold (spent by a transaction that paid the seller), moved (spent
-- otherwise, which is how an owner cancels for good), delisted (hidden by the seller here).
CREATE TABLE market_listings (
  id             bigserial PRIMARY KEY,
  inscription_id text NOT NULL,
  txid           text NOT NULL,
  vout           integer NOT NULL,
  seller         text NOT NULL,
  payout         text NOT NULL,
  price          bigint NOT NULL,
  postage        bigint NOT NULL,
  psbt           text NOT NULL,
  manage_hash    text NOT NULL,
  status         text NOT NULL DEFAULT 'active',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  closed_txid    text,
  closed_height  integer
);
CREATE UNIQUE INDEX market_listings_active_outpoint ON market_listings (txid, vout) WHERE status = 'active';
CREATE INDEX market_listings_status ON market_listings (status, created_at DESC);
CREATE INDEX market_listings_price ON market_listings (price) WHERE status = 'active';
CREATE INDEX market_listings_inscription ON market_listings (inscription_id, created_at DESC);
CREATE INDEX market_listings_seller ON market_listings (seller, status);
`,
  },
  {
    version: 4,
    name: 'atomic swap notice board',
    sql: `
-- An offer is the text GlobalBoost Burner makes for an atomic swap (hash-timelock) between
-- BSTY and BTC, LTC or DOGE. The board shows it until it expires or its maker closes it.
-- It holds no key and no coin; amounts are in the smallest unit of each coin.
CREATE TABLE swap_offers (
  id           bigserial PRIMARY KEY,
  hash         text NOT NULL UNIQUE,
  payload      text NOT NULL,
  give_net     text NOT NULL,
  give_amount  bigint NOT NULL,
  want_net     text NOT NULL,
  want_amount  bigint NOT NULL,
  expires_at   timestamptz NOT NULL,
  taker_window integer NOT NULL,
  gap          integer NOT NULL,
  manage_hash  text NOT NULL,
  status       text NOT NULL DEFAULT 'open',
  created_at   timestamptz NOT NULL DEFAULT now(),
  closed_at    timestamptz
);
CREATE INDEX swap_offers_open ON swap_offers (give_net, want_net, expires_at) WHERE status = 'open';

-- A taker's answer (the terms the burner makes when an offer is taken). Only the maker reads them.
CREATE TABLE swap_answers (
  id           bigserial PRIMARY KEY,
  offer_id     bigint NOT NULL REFERENCES swap_offers (id) ON DELETE CASCADE,
  payload      text NOT NULL,
  taker_refund timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (offer_id, payload)
);
`,
  },
  {
    version: 5,
    name: 'treasury desk orders',
    sql: `
-- The treasury desk sells BSTY out of the operator's own stock. An order says where the BSTY
-- goes and which SimpleSwap exchange carries the payment to the operator's address. No key and
-- no coin is kept here: the operator pays from a wallet of its own, and the payment is found
-- on the chain.
CREATE TABLE treasury_orders (
  id              text PRIMARY KEY,
  status          text NOT NULL DEFAULT 'waiting',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  exchange_id     text NOT NULL UNIQUE,
  exchange_status text NOT NULL DEFAULT 'waiting',
  pay_from        text NOT NULL,
  pay_amount      text NOT NULL,
  intake          text NOT NULL,
  intake_expected text,
  intake_received text,
  rate            text NOT NULL,
  owed            bigint,
  address         text NOT NULL,
  due_height      integer,
  due_at          timestamptz,
  payout_txid     text,
  payout_vout     integer,
  sent_at         timestamptz,
  note            text
);
CREATE INDEX treasury_orders_status ON treasury_orders (status, created_at DESC);
-- One payment settles one order.
CREATE UNIQUE INDEX treasury_orders_payout ON treasury_orders (payout_txid, payout_vout) WHERE payout_txid IS NOT NULL;
`,
  },
];
