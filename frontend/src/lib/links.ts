/** Links to the rest of the GlobalBoost ecosystem, and helpers for links inside the explorer. */

export interface EcoLink {
  label: string;
  href: string;
  /** Internal route (react-router) instead of an external site. */
  internal?: boolean;
  description: string;
}

export interface EcoGroup {
  title: string;
  links: EcoLink[];
}

const BB = 'https://bitbucket.org/globalboost';
const GH = 'https://github.com/NetworksManager';

/** Where this explorer's code lives. GitHub is the source of truth; Bitbucket and GitLab are copies of it. */
export const SOURCE_URL = `${GH}/ordpool-globalboost`;

/** Addresses the pages link to by name. The burner's own address comes from the server (lib/site). */
export const ECO = {
  /** GlobalBoost Wallet: the desktop wallet with a node and the miner inside. */
  wallet: 'https://globalboost.ai/#wallet',
  walletDownloads: `${BB}/globalboost-wallet/downloads/`,
  walletSource: `${GH}/globalboost-wallet`,
  /** The optimized yescrypt miner, on its own. */
  miner: `${GH}/bsty-miner`,
  burner: 'https://burner.globalboost.ai/',
  burnerSource: `${GH}/globalboost-burner-wallet`,
  ord: `${GH}/ord-globalboost`,
} as const;

export const ECOSYSTEM: EcoGroup[] = [
  {
    title: 'GlobalBoost',
    links: [
      { label: 'globalboost.ai', href: 'https://globalboost.ai', description: 'The main site: privacy roadmap, AI and the new wallet.' },
      { label: 'globalboo.st', href: 'https://globalboo.st', description: 'Project home, guides and community.' },
      { label: 'Boostr', href: 'https://boostr.live', description: 'Private video calls from GlobalBoost.' },
      { label: 'GlobalBoost Studio', href: 'https://studio.globalboost.ai', description: 'Private AI studio that runs in your browser.' },
      { label: 'Privacy here', href: '/privacy', internal: true, description: 'What this explorer sees and keeps, and how to show it less.' },
    ],
  },
  {
    title: 'Wallets and tools',
    links: [
      { label: 'GlobalBoost Burner', href: ECO.burner, description: 'A wallet in your browser, ready in one click: create, buy and sell Ordinals, swap coins person to person.' },
      { label: 'GlobalBoost Wallet', href: ECO.wallet, description: 'Desktop wallet with a built-in node, the miner, Tor, Ordinals and the market.' },
      { label: 'Wallet downloads', href: ECO.walletDownloads, description: 'Windows, Linux and macOS installers with checksums.' },
      { label: 'bsty-miner', href: ECO.miner, description: 'The optimized yescrypt miner for BSTY, also built into the wallet.' },
      { label: 'Paper Wallet', href: 'https://paperwallet.globalboost.ai', description: 'Make a BSTY paper wallet offline, in your browser.' },
      { label: 'Get BSTY', href: '/swap', internal: true, description: 'From any coin to BSTY: person to person, through a swap service, or on an exchange.' },
      { label: 'Inscribe', href: '/inscribe', internal: true, description: 'Create an inscription: a photo or a few words, or every field there is.' },
      { label: 'Market', href: '/market', internal: true, description: 'Buy and sell inscriptions wallet to wallet. The explorer never holds keys or coins.' },
      { label: 'Live news feed', href: '/news', internal: true, description: 'News inscriptions and on-chain messages as they are broadcast.' },
    ],
  },
  {
    title: 'Explorers and docs',
    links: [
      { label: 'Ordpool GlobalBoost', href: '/', internal: true, description: 'This explorer: blocks, mempool, inscriptions, runes.' },
      { label: 'Ordinals explorer (ord)', href: 'https://ordinals.globalboost.info', description: 'ord-globalboost, the reference Ordinals index.' },
      { label: 'Block explorer', href: 'https://explorer.globalboo.st', description: 'Classic BSTY block explorer.' },
      { label: 'Classic inscriber', href: 'https://inscribe.globalboost.info', description: 'The earlier web inscribing tool.' },
      { label: 'Developers', href: 'https://globalboo.st/developers', description: 'RPC, full node and integration guides.' },
      { label: 'Mining guide', href: 'https://globalboo.st/mining-guide', description: 'Mine BSTY with yescrypt.' },
      { label: 'Explorer API', href: '/docs/api', internal: true, description: 'This explorer’s public REST and WebSocket API.' },
    ],
  },
  {
    title: 'Source code',
    links: [
      { label: 'GlobalBoost on Bitbucket', href: BB, description: 'All public repositories.' },
      { label: 'GlobalBoost-Y', href: `${BB}/globalboost-y`, description: 'GlobalBoost Core: the full node and wallet.' },
      { label: 'globalboost-wallet', href: ECO.walletSource, description: 'The desktop wallet, with its node and miner.' },
      { label: 'globalboost-burner-wallet', href: ECO.burnerSource, description: 'The burner wallet: keys, market, minting and atomic swaps, all in the browser.' },
      { label: 'bsty-miner', href: ECO.miner, description: 'The yescrypt miner.' },
      { label: 'ord-globalboost', href: ECO.ord, description: 'ord, adapted to GlobalBoost.' },
      { label: 'ordpool-globalboost', href: SOURCE_URL, description: 'This explorer, on GitHub.' },
      { label: 'ordpool-globalboost (Bitbucket)', href: `${BB}/ordpool-globalboost`, description: 'A copy of this explorer’s code, kept in step with GitHub.' },
      { label: 'ordpool-globalboost (GitLab)', href: 'https://gitlab.com/globalboost-group/ordpool-globalboost', description: 'A second copy, also kept in step.' },
      { label: 'bstypaperwallet', href: `${BB}/bstypaperwallet`, description: 'The paper wallet.' },
    ],
  },
];

export const ORD_EXPLORER = 'https://ordinals.globalboost.info';
export const ordInscriptionUrl = (id: string) => `${ORD_EXPLORER}/inscription/${id}`;

/** Query-string filters understood by /explore (and the API's /inscriptions). */
export type ExploreFilters = Record<string, string | string[] | undefined | null>;

export function exploreUrl(filters: ExploreFilters, path = '/explore'): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v === undefined || v === null || v === '') continue;
    for (const x of Array.isArray(v) ? v : [v]) p.append(k, x);
  }
  const s = p.toString();
  return s ? `${path}?${s}` : path;
}

export const newsUrl = (filters: ExploreFilters) => exploreUrl(filters, '/news');

/** The part of a metaprotocol after its last "|", shared by a family of inscriptions ("GlobalBoost Ordinal"). */
export function metaprotocolFamily(mp: string | null | undefined): string | null {
  if (!mp || !mp.includes('|')) return null;
  const tail = mp.slice(mp.lastIndexOf('|') + 1).trim();
  return tail.length >= 3 ? tail : null;
}
