/**
 * What this installation has switched on (GET /api/v1/site): where the burner
 * wallet lives, which ways of getting BSTY are set up, and what the operator
 * does about privacy. Until the answer is there, and if it never comes, the
 * pages use the defaults below, which promise nothing that needs a setting.
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import { DEFAULT_BURNER_URL, burnerLinks, type BurnerLinks } from './burner';
import type { DeskInfo } from './treasury';

export type Trust = 'trustless' | 'third-party' | 'exchange' | 'desk';

export interface SiteInfo {
  name: string;
  release: string | null;
  burner: { url: string };
  market: { enabled: boolean };
  swap: {
    board: { enabled: boolean; trust: Trust };
    simpleswap: { enabled: boolean; fiat: boolean; trust: Trust };
    /** The treasury desk: the operator sells BSTY from its own stock. Off unless the operator set it up. */
    treasury: DeskInfo;
    biconomy: { enabled: boolean; symbol: string; tradeUrl: string | null; trust: Trust };
  };
  privacy: { accessLog: boolean | null; swapForwardsAddress: boolean; onionUrl: string | null };
}

export const DEFAULT_SITE: SiteInfo = {
  name: 'Ordpool GlobalBoost',
  release: null,
  burner: { url: DEFAULT_BURNER_URL },
  market: { enabled: true },
  swap: {
    board: { enabled: true, trust: 'trustless' },
    simpleswap: { enabled: false, fiat: false, trust: 'third-party' },
    treasury: { enabled: false, trust: 'desk' },
    biconomy: { enabled: true, symbol: 'BSTY_USDT', tradeUrl: null, trust: 'exchange' },
  },
  // Not known until the server says so. The privacy page only claims what it was told.
  privacy: { accessLog: null, swapForwardsAddress: false, onionUrl: null },
};

interface SiteState {
  site: SiteInfo;
  /** False until the server has answered, or failed to. */
  loaded: boolean;
  burner: BurnerLinks;
}

const SiteContext = createContext<SiteState>({ site: DEFAULT_SITE, loaded: false, burner: burnerLinks(DEFAULT_BURNER_URL) });

export function SiteProvider({ children }: { children: ReactNode }) {
  const [site, setSite] = useState<SiteInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const ctl = new AbortController();
    api<SiteInfo>('/site', ctl.signal)
      .then(setSite)
      // No answer: the defaults stand, and the pages stop waiting.
      .catch(() => undefined)
      .finally(() => !ctl.signal.aborted && setLoaded(true));
    return () => ctl.abort();
  }, []);
  const value = useMemo<SiteState>(() => {
    // An older server does not know the desk: it is off then.
    const s = site ? { ...site, swap: { ...site.swap, treasury: site.swap.treasury ?? DEFAULT_SITE.swap.treasury } } : DEFAULT_SITE;
    return { site: s, loaded, burner: burnerLinks(s.burner?.url) };
  }, [site, loaded]);
  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}

export const useSite = () => useContext(SiteContext);
/** Links into the burner wallet this installation points at. */
export const useBurner = () => useContext(SiteContext).burner;
