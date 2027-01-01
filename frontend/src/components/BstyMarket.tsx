/**
 * The BSTY market on Biconomy, an exchange that lists BSTY against USDT, and
 * the short widget that points to every way of getting BSTY.
 *
 * Only public market data is shown. Buying there takes an account at the
 * exchange; the explorer never sees it and never asks for exchange keys.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, ErrorBox, Loading, Stat } from './ui';
import { TrustBadge } from './Burner';
import { useApi } from '../lib/hooks';
import { useSite } from '../lib/site';
import { plain, spread, type BoardOffer, type BstyMarket } from '../lib/swap';

const pct = (f: number | null, digits = 1) => (f === null ? '–' : `${(f * 100).toFixed(digits)}%`);
const usd = (n: number | null) => (n === null ? '–' : plain(n, 4));

/** Asks again every 30 seconds while the page is open. */
function useMarket(spend: string | null) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  return useApi<BstyMarket>(`/swap/bsty-market${spend ? `?spend=${encodeURIComponent(spend)}` : ''}`, [tick]);
}

/** Price, volume and what an amount of USDT would buy against the order book. */
export function BstyMarketCard() {
  const { site } = useSite();
  const [spend, setSpend] = useState('25');
  const amount = /^\d{1,9}(\.\d{1,6})?$/.test(spend) && Number(spend) > 0 ? spend : null;
  const { data: m, error } = useMarket(amount);
  const tradeUrl = m?.tradeUrl ?? site.swap.biconomy.tradeUrl;
  const sp = m ? spread(m) : null;
  return (
    <Card title={<span className="row" style={{ gap: 8 }}>BSTY / USDT on Biconomy <TrustBadge kind="exchange" /></span>} more={tradeUrl && <a href={tradeUrl} target="_blank" rel="noopener noreferrer" className="small">Open the market ↗</a>}>
      {error ? <ErrorBox error={error} /> : !m ? <Loading lines={4} /> : !m.available ? (
        <div className="notice warn">{m.note ?? 'The exchange could not be read just now.'} {tradeUrl && <a href={tradeUrl} target="_blank" rel="noopener noreferrer">Look at the market on Biconomy ↗</a>}</div>
      ) : (
        <>
          <div className="grid grid-4">
            <Stat label="Last price" value={<>{usd(m.last)} <span className="dim small">USDT</span></>} sub={m.change !== null ? `${m.change >= 0 ? '+' : ''}${pct(m.change)} in a day` : null} />
            <Stat label="Sell / buy" value={<span style={{ fontSize: 17 }}>{usd(m.ask)} / {usd(m.bid)}</span>} sub={sp !== null ? `${pct(sp)} apart` : null} />
            <Stat label="Traded in a day" value={<>{m.volumeBase !== null ? plain(m.volumeBase, 3) : '–'} <span className="dim small">BSTY</span></>} sub={m.volumeQuote !== null ? `${plain(m.volumeQuote, 3)} USDT` : null} />
            <Stat label="On offer now" value={<>{plain(m.depth.askBase, 3)} <span className="dim small">BSTY</span></>} sub="in the part of the book shown" />
          </div>
          <div className="market-calc">
            <label className="field"><span className="label">If you spend (USDT)</span>
              <input className="input" inputMode="decimal" value={spend} onChange={(e) => setSpend(e.target.value.replace(/[^\d.]/g, ''))} />
            </label>
            <div className="field"><span className="label">the book gives you about</span>
              <div className="input swap-estimate">
                {!m.buy ? <span className="dim">Enter an amount</span> : m.buy.base <= 0 ? <span className="dim">Nobody is selling right now</span> : (
                  <><strong>{plain(m.buy.base, 5)} BSTY</strong> <span className="dim small">at {m.buy.average !== null ? plain(m.buy.average, 4) : '–'} USDT each, before fees</span></>
                )}
              </div>
            </div>
          </div>
          {m.buy && !m.buy.filled && m.buy.base > 0 && <div className="notice warn" style={{ marginTop: 10 }}>The sell side of the book holds only about {plain(m.buy.quote, 3)} USDT worth of BSTY right now. A larger order would wait, or would have to be a limit order at your own price.</div>}
          {((sp !== null && sp > 0.05) || (m.volumeQuote !== null && m.volumeQuote < 1000)) && (
            <p className="small muted" style={{ marginBottom: 0 }}>This is a quiet market: the buy and sell prices are far apart and little is traded in a day. A limit order at a price you choose usually does better than buying at market. For larger amounts, an offer on the swap board can be the better way.</p>
          )}
        </>
      )}
    </Card>
  );
}

/** The compact card for the dashboard and the marketplace: the ways to BSTY that are switched on, open offers, and the exchange price as a footnote. */
export function GetBstyCard({ title = 'Get BSTY', blurb }: { title?: string; blurb?: string }) {
  const { site } = useSite();
  const desk = site.swap.treasury;
  const market = useApi<BstyMarket>(site.swap.biconomy.enabled ? '/swap/bsty-market' : null);
  const offers = useApi<{ total: number; items: BoardOffer[] }>(site.swap.board.enabled ? '/swap/offers?give=bsty&limit=1' : null);
  const m = market.data?.available ? market.data : null;
  return (
    <Card title={title} more={<Link to="/swap">All ways ›</Link>}>
      <p className="small muted" style={{ marginTop: 0 }}>{blurb ?? 'BSTY pays for inscriptions and for what is on the market. Each way to get some says whom it asks you to trust.'}</p>
      <div className="get-bsty">
        {desk.enabled && desk.open && (
          <Link to="/swap?via=desk" className="get-way">
            <span className="row" style={{ gap: 8 }}><b>{desk.card ? 'With a card, or any coin' : 'With any coin'}</b> <TrustBadge kind="desk" /></span>
            <span className="small dim">Buy from the {desk.name} treasury. It sends BSTY from its own stock to your burner wallet.</span>
          </Link>
        )}
        {site.swap.board.enabled && (
          <Link to="/swap?via=atomic" className="get-way">
            <span className="row" style={{ gap: 8 }}><b>Swap BTC, LTC or DOGE</b> <TrustBadge kind="trustless" /></span>
            <span className="small dim">Person to person in the burner wallet. {offers.data ? `${offers.data.total} open ${offers.data.total === 1 ? 'offer sells' : 'offers sell'} BSTY.` : ''}</span>
          </Link>
        )}
        <Link to="/swap?via=simpleswap" className="get-way">
          <span className="row" style={{ gap: 8 }}><b>Any coin{site.swap.simpleswap.fiat ? ' or a card' : ''}</b> <TrustBadge kind="third-party" /></span>
          <span className="small dim">SimpleSwap turns it into LTC, BTC or DOGE. Then go on to BSTY.</span>
        </Link>
      </div>
      {site.swap.biconomy.enabled && (
        <p className="small dim" style={{ marginBottom: 0 }}>
          {m?.last ? <>Last price on the Biconomy exchange: {plain(m.last, 4)} USDT per BSTY. </> : null}
          <Link to="/swap?via=biconomy">Buying on the exchange</Link> is the optional, longest way.
        </p>
      )}
    </Card>
  );
}
