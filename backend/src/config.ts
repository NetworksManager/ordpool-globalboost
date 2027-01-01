import { readFileSync, existsSync } from 'node:fs';

function env(name: string, fallback?: string): string {
  const v = process.env[name];
  if (v === undefined || v === '') {
    if (fallback === undefined) throw new Error(`Missing required environment variable ${name}`);
    return fallback;
  }
  return v;
}

function envInt(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`Environment variable ${name} must be a number, got "${v}"`);
  return n;
}

function envBool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

/** Optional: load KEY=VALUE pairs from a file named in ENV_FILE or ./.env (without overriding real env). */
function loadDotEnv(): void {
  const file = process.env.ENV_FILE || '.env';
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv();

export type Role = 'all' | 'api' | 'indexer';

export const config = {
  role: env('ROLE', 'all') as Role,

  rpc: {
    url: env('BSTY_RPC_URL', 'http://127.0.0.1:8225'),
    user: process.env.BSTY_RPC_USER || '',
    password: process.env.BSTY_RPC_PASSWORD || '',
    cookieFile: process.env.BSTY_RPC_COOKIE_FILE || '',
    timeoutMs: envInt('BSTY_RPC_TIMEOUT_MS', 120_000),
  },

  db: {
    url: env('DATABASE_URL', 'postgres://ordpool:ordpool@127.0.0.1:5432/ordpool'),
    poolSize: envInt('DATABASE_POOL_SIZE', 10),
  },

  api: {
    host: env('API_HOST', '0.0.0.0'),
    port: envInt('API_PORT', 3000),
    corsOrigins: env('CORS_ORIGINS', '*'),
    rateLimitPerMinute: envInt('API_RATE_LIMIT_PER_MINUTE', 600),
    trustProxy: envBool('TRUST_PROXY', true),
  },

  indexer: {
    /** Number of blocks fetched and written per database transaction during catch-up. */
    batchBlocks: envInt('INDEXER_BATCH_BLOCKS', 25),
    /** Stop adding blocks to a batch once it holds this many transactions. */
    batchTxs: envInt('INDEXER_BATCH_TXS', 5000),
    pollMs: envInt('INDEXER_POLL_MS', 5000),
    /** Start height for inscription parsing (blocks below are indexed but not scanned for envelopes). */
    inscriptionStartHeight: envInt('INSCRIPTION_START_HEIGHT', 0),
    /** Max backward hops when computing the ordinal number of a sat on demand. */
    satTraceMaxHops: envInt('SAT_TRACE_MAX_HOPS', 25_000),
    /** Largest inscription body kept in the database (bytes). */
    maxContentBytes: envInt('MAX_CONTENT_BYTES', 4_000_000),
  },

  mempool: {
    pollMs: envInt('MEMPOOL_POLL_MS', 3000),
    /** Max number of new mempool transactions decoded per poll. */
    decodePerPoll: envInt('MEMPOOL_DECODE_PER_POLL', 1000),
    /** Max number of decoded mempool transactions kept in memory. */
    maxDecoded: envInt('MEMPOOL_MAX_DECODED', 50_000),
  },

  market: {
    /** Turn the marketplace API off with MARKET_ENABLED=false (the pages then say so). */
    enabled: envBool('MARKET_ENABLED', true),
  },

  /** GlobalBoost Burner, the browser wallet the explorer hands off to (docs/BURNER.md). */
  burner: {
    url: env('BURNER_URL', 'https://burner.globalboost.ai/'),
  },

  /** Getting BSTY: the ways on /swap (docs/SWAP.md). None of them gives the explorer a key or a coin. */
  swap: {
    simpleswap: {
      /** Affiliate API key from partners.simpleswap.io. Empty: the SimpleSwap part of /swap is off. Never sent to browsers. */
      apiKey: process.env.SIMPLESWAP_API_KEY || '',
      /** SimpleSwap gives fiat (card) exchanges a key of their own. Empty: no fiat currencies are offered. */
      fiatApiKey: process.env.SIMPLESWAP_FIAT_API_KEY || '',
      apiUrl: env('SIMPLESWAP_API_URL', 'https://api.simpleswap.io'),
      timeoutMs: envInt('SIMPLESWAP_TIMEOUT_MS', 15_000),
      /** Pass the visitor's internet address on to SimpleSwap (x-client-ip). Off by default: SimpleSwap then only sees this server. */
      forwardClientIp: envBool('SIMPLESWAP_FORWARD_CLIENT_IP', false),
    },
    biconomy: {
      /** Public market data only (price, order book). No key is used and no order is ever placed. */
      enabled: envBool('BICONOMY_ENABLED', true),
      apiUrl: env('BICONOMY_API_URL', 'https://api.biconomy.com'),
      symbol: env('BICONOMY_SYMBOL', 'BSTY_USDT'),
      tradeUrl: env('BICONOMY_TRADE_URL', 'https://www.biconomy.com/exchange/BSTY_USDT'),
      timeoutMs: envInt('BICONOMY_TIMEOUT_MS', 10_000),
    },
    /**
     * The treasury desk: the operator sells BSTY out of its own stock to people who pay with a card or a coin
     * through SimpleSwap (docs/SWAP.md). The explorer keeps the orders; it holds no key and sends nothing.
     * Off unless TREASURY_ENABLED is on and every part below is set.
     */
    desk: {
      enabled: envBool('TREASURY_ENABLED', false),
      /** False: the desk takes no new orders (out of stock, away). Orders already made and the desk page go on. */
      open: envBool('TREASURY_OPEN', true),
      /** False: the desk takes coins only, not card or bank payments. */
      card: envBool('TREASURY_CARD', true),
      /** Who runs the desk, as the page names them. */
      name: env('TREASURY_NAME', 'GlobalBoost'),
      /** The one coin the desk is paid in, as SimpleSwap names it (ticker:network). */
      intake: env('TREASURY_INTAKE', 'ltc:ltc'),
      /** The operator's own receiving address for that coin. A public address, not a key. */
      address: process.env.TREASURY_INTAKE_ADDRESS || '',
      extraId: process.env.TREASURY_INTAKE_EXTRA_ID || '',
      /** BSTY paid for one intake coin. The operator sets the price and changes it here. */
      rate: process.env.TREASURY_RATE || '',
      /** Smallest and largest order, in the intake coin. Empty: no limit of the desk's own. */
      min: process.env.TREASURY_MIN || '',
      max: process.env.TREASURY_MAX || '',
      /** How soon the operator promises to send the BSTY, in hours. Shown to buyers. */
      hours: envInt('TREASURY_PAYOUT_HOURS', 24),
      /** How buyers reach the desk: an email address or an https link. Shown on every order. */
      contact: process.env.TREASURY_CONTACT || '',
      /** Opens the desk page (/desk) for the operator. At least 24 characters. Never sent to browsers by the server. */
      adminToken: process.env.TREASURY_ADMIN_TOKEN || '',
    },
    board: {
      /** Notice board for atomic swap offers made in GlobalBoost Burner. */
      enabled: envBool('SWAP_BOARD_ENABLED', true),
      /** Most offers shown as open at one time. New ones are refused above it. */
      maxOpen: envInt('SWAP_BOARD_MAX_OPEN', 500),
    },
  },

  privacy: {
    /** Whether the web server keeps an access log (ACCESS_LOG in .env, read by Caddy too). The site says what is true. */
    accessLog: (process.env.ACCESS_LOG || 'discard').trim().toLowerCase() !== 'discard',
    /** The explorer's onion address, if the operator runs one. Shown on the privacy page. */
    onionUrl: process.env.ONION_URL || '',
  },

  site: {
    name: env('SITE_NAME', 'Ordpool GlobalBoost'),
    publicUrl: env('PUBLIC_URL', 'https://ordpool.globalboost.ai'),
    /** Release of this code. Kept equal to package.json by a test. */
    release: '1.3.0',
  },
};

export type Config = typeof config;
