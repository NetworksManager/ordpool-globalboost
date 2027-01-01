/**
 * What this installation has switched on, for the pages: where the burner
 * wallet lives, which ways of getting BSTY are set up, and what the operator
 * does about privacy. Nothing here is secret, and no key is ever part of it.
 */
import type { FastifyInstance } from 'fastify';
import { config } from '../../config.js';
import { deskInfo, deskSettings } from '../../lib/treasury.js';

/** An https (or local http) address with a slash at the end, or null. */
export function webAddress(text: string): string | null {
  try {
    const u = new URL(text.trim());
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname.endsWith('.onion');
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null;
    u.hash = '';
    u.search = '';
    return u.toString().replace(/\/?$/, '/');
  } catch {
    return null;
  }
}

export function siteInfo(c = config) {
  const s = c.swap;
  return {
    name: c.site.name,
    release: c.site.release,
    /** GlobalBoost Burner: the wallet the explorer opens for creating, buying, selling and swapping. */
    burner: { url: webAddress(c.burner.url) ?? 'https://burner.globalboost.ai/' },
    market: { enabled: c.market.enabled },
    swap: {
      /** Atomic swaps in the burner, with the explorer as a notice board. Nobody in the middle. */
      board: { enabled: s.board.enabled, trust: 'trustless' },
      /** A third party swaps: you trust SimpleSwap with the coins you send it. */
      simpleswap: { enabled: !!s.simpleswap.apiKey, fiat: !!s.simpleswap.fiatApiKey, trust: 'third-party' },
      /**
       * The treasury desk: the operator sells BSTY from its own stock. You pay first and trust the
       * operator to send. Only on when the operator has set every part of it.
       */
      treasury: deskInfo(deskSettings(s.desk, !!s.simpleswap.apiKey).desk, !!s.simpleswap.fiatApiKey),
      /** An exchange with accounts: you trust Biconomy with what you deposit. Optional, and the longest way. */
      biconomy: { enabled: s.biconomy.enabled, symbol: s.biconomy.symbol, tradeUrl: webAddress(s.biconomy.tradeUrl)?.replace(/\/$/, '') ?? null, trust: 'exchange' },
    },
    privacy: {
      /** The web server writes an access log (internet addresses and pages). Off unless the operator turns it on. */
      accessLog: c.privacy.accessLog,
      /** SimpleSwap is told the visitor's internet address. Off unless the operator turns it on. */
      swapForwardsAddress: !!s.simpleswap.apiKey && s.simpleswap.forwardClientIp,
      onionUrl: webAddress(c.privacy.onionUrl),
    },
  };
}

export default async function siteRoutes(app: FastifyInstance) {
  app.get('/api/v1/site', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=60');
    return siteInfo();
  });
}
