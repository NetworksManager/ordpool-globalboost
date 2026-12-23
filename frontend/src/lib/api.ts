/**
 * API client. By default the UI talks to the same origin it is served from.
 * Set VITE_API_BASE (and optionally VITE_CONTENT_BASE) at build time when the
 * UI is hosted elsewhere, for example on GitHub Pages.
 */
const trim = (s: string) => s.replace(/\/+$/, '');

export const API_BASE = trim(import.meta.env.VITE_API_BASE ?? '');
export const CONTENT_BASE = trim(import.meta.env.VITE_CONTENT_BASE ?? API_BASE);

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API_BASE}/api/v1${path}`, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.error) msg = body.error;
    } catch {
      /* keep status text */
    }
    throw new ApiError(res.status, msg);
  }
  const type = res.headers.get('content-type') ?? '';
  return (type.includes('json') ? res.json() : res.text()) as Promise<T>;
}

/** POST with a JSON body; errors carry the API's own message. */
export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}/api/v1${path}`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error ?? `${res.status} ${res.statusText}`);
  return json as T;
}

export const contentUrl = (id: string) => `${CONTENT_BASE}/content/${id}`;
export const previewUrl = (id: string) => `${CONTENT_BASE}/preview/${id}`;

export function wsUrl(): string {
  if (API_BASE) return API_BASE.replace(/^http/, 'ws') + '/api/v1/ws';
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/api/v1/ws`;
}

// ---- Response types ----

export interface Block {
  height: number;
  hash: string;
  previousHash: string | null;
  nextHash: string | null;
  time: number;
  medianTime: number;
  version: number;
  bits: string;
  nonce: number;
  difficulty: number;
  chainwork: string;
  merkleRoot: string;
  size: number;
  strippedSize: number;
  weight: number;
  txCount: number;
  subsidy: number;
  fees: number;
  reward: number;
  totalOut: number;
  firstSat: number;
  coinbaseHex: string;
  coinbaseTag: string;
  feeRange: { min: number; median: number; max: number } | null;
  inscriptionCount: number;
  runestoneCount: number;
  confirmations: number;
}

export interface IoSummary {
  txid?: string;
  vout?: number;
  value: number;
  address: string | null;
  type: string;
  spent?: boolean;
  inscriptions?: { id: string; number: number }[];
}

export interface TxSummary {
  txid: string;
  blockHeight: number | null;
  blockTime: number | null;
  fee: number;
  vsize: number;
  feeRate: number;
  isCoinbase: boolean;
  flags: number;
  totalOut: number;
  inputCount: number;
  outputCount: number;
  inputs: IoSummary[];
  outputs: IoSummary[];
  inscriptionsCreated: { id: string; number: number; contentType: string | null; kind: string }[];
  delta?: number;
}

export interface InscriptionCard {
  id: string;
  number: number;
  contentType: string | null;
  kind: ContentKind;
  contentLength: number;
  genesisHeight: number;
  genesisTime: number;
  location: string | null;
  outputValue: number | null;
  address?: string;
  brc20: Brc20 | null;
  title?: string | null;
  metaprotocol?: string | null;
  /** ord-globalboost's number (cursed inscriptions are negative before the jubilee). */
  ordNumber?: number | null;
  isNews?: boolean;
  charms?: Charm[];
}

export interface Charm {
  name: string;
  icon: string;
}

export interface NewsEvent {
  title: string | null;
  category: string | null;
  location: string | null;
  summary: string | null;
  date: string | null;
  link: string | null;
  image: string | null;
}

export interface NewsItem {
  id: string;
  number: number | null;
  ordNumber: number | null;
  confirmed: boolean;
  title: string | null;
  date: string | null;
  timezone: string | null;
  notes: string | null;
  events: NewsEvent[];
  categories: string[];
  locations: string[];
  metaprotocol: string | null;
  contentType: string | null;
  contentLength: number;
  kind: ContentKind | null;
  genesis: { txid: string; height: number | null; time: number; fee: number | null };
  address: string | null;
  outputValue: number | null;
  charms: Charm[];
}

export interface MessageItem {
  txid: string;
  vout: number;
  height: number | null;
  time: number;
  value: number;
  confirmed: boolean;
  scriptHex: string;
  pushes: string[];
  text: string | null;
  protocol: string | null;
}

export interface Paged<T> {
  total: number;
  page: number;
  limit: number;
  pending: T[];
  items: T[];
  filters?: Record<string, string | string[]>;
}

export type ContentKind = 'image' | 'text' | 'html' | 'svg' | 'json' | 'audio' | 'video' | 'model' | 'pdf' | 'other';

export interface Brc20 {
  p: string;
  op: 'deploy' | 'mint' | 'transfer';
  tick: string;
  max?: string;
  lim?: string;
  dec?: string;
  amt?: string;
}

export interface ProjectedBlock {
  index: number;
  txCount: number;
  vsize: number;
  weight: number;
  totalFees: number;
  medianFee: number;
  feeRange: number[];
}

export interface RecommendedFees {
  fastestFee: number;
  halfHourFee: number;
  hourFee: number;
  economyFee: number;
  minimumFee: number;
}

export interface MempoolSummary {
  count: number;
  vsize: number;
  totalFees: number;
  minFeeRate: number;
  projectedBlocks: ProjectedBlock[];
  recommended: RecommendedFees;
  histogram: [number, number][];
  updatedAt: number;
}

export interface MempoolTx {
  txid: string;
  vsize: number;
  fee: number;
  feeRate: number;
  effectiveFeeRate: number;
  time: number;
  value: number;
  inscriptions: number;
}

export const TX_FLAG = { INSCRIPTION: 1, RUNESTONE: 2, MESSAGE: 4, SEGWIT: 8, TAPROOT: 16, RBF: 32 } as const;

// ---- marketplace ----

export interface Listing {
  id: number;
  status: 'active' | 'sold' | 'moved' | 'delisted';
  /** Boosts paid to the seller. */
  price: number;
  /** Boosts on the offered output; they go to the buyer with the inscription. */
  postage: number;
  seller: string;
  payout: string;
  outpoint: { txid: string; vout: number };
  createdAt: string;
  updatedAt: string;
  closed: { txid: string; height: number | null } | null;
  /** A transaction spending the output is in the mempool. */
  pending: boolean;
  inscription: InscriptionCard | null;
}

export interface ListingDetail extends Listing {
  psbt: string;
  /** The offer was re-checked against the chain for this response. */
  verified: boolean;
  onOutput: InscriptionCard[];
}

export interface SellDraft {
  psbt: string;
  sighash: string;
  inscription: { id: string; number: number };
  owner: string;
  outpoint: { txid: string; vout: number };
  postage: number;
  inscriptionsOnOutput: number;
  price: number;
  payout: string;
}

export interface PurchaseDraft {
  psbt: string;
  price: number;
  fee: number;
  vsize: number;
  feeRate: number;
  cost: number;
  inputs: { txid: string; vout: number; value: number; role: string }[];
  outputs: {
    padReturn: { address: string; value: number };
    inscription: { address: string; value: number };
    seller: { address: string; value: number };
    change: { address: string; value: number } | null;
  };
}
