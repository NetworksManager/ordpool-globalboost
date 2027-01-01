import { Link } from 'react-router-dom';
import { BlockStrip } from '../components/BlockStrip';
import { FeeCards } from '../components/FeeCards';
import { SearchBar } from '../components/SearchBar';
import { InscriptionGrid } from '../components/Inscription';
import { Card, Stat, TimeAgo, Amount, FeeRate, Hash, Loading } from '../components/ui';
import { useLive } from '../lib/live';
import { useApi, useTitle } from '../lib/hooks';
import type { InscriptionCard, NewsItem, MessageItem, Paged } from '../lib/api';
import { Numbers } from '../components/News';
import { BurnerStrip } from '../components/Burner';
import { GetBstyCard } from '../components/BstyMarket';
import { ECO } from '../lib/links';
import { useSite } from '../lib/site';
import { bsty, bytes, compact, difficulty, duration, hashrate, num, vbytes } from '../lib/format';
import type { Stats } from './Stats';

export function Home() {
  const { site } = useSite();
  // A card only where one can be used: at the treasury desk, or through SimpleSwap's card partner.
  const card = (site.swap.treasury.enabled && site.swap.treasury.open && site.swap.treasury.card) || site.swap.simpleswap.fiat;
  useTitle(null);
  const { blocks, mempool, recent, blockTick } = useLive();
  const stats = useApi<Stats>('/stats', [blockTick]);
  const latest = useApi<InscriptionCard[]>('/inscriptions/latest?limit=12', [blockTick]);
  const { feedTick } = useLive();
  const news = useApi<Paged<NewsItem>>('/news?limit=3', [feedTick]);
  const ops = useApi<Paged<MessageItem>>('/messages?limit=3', [feedTick]);
  const newsItems = [...(news.data?.pending ?? []), ...(news.data?.items ?? [])].slice(0, 3);
  const opItems = [...(ops.data?.pending ?? []), ...(ops.data?.items ?? [])].slice(0, 2);
  const s = stats.data;

  return (
    <>
      <section className="hero">
        <div>
          <span className="badge red" style={{ marginBottom: 10 }}>BSTY · Ordinals · Runes</span>
          <h1>The GlobalBoost block explorer with inscriptions built in</h1>
          <p>Blocks, transactions, addresses of every type, the live mempool, and every inscription ever written to the GlobalBoost chain.</p>
          <div className="hero-search"><SearchBar big /></div>
        </div>
        <Card title="Transaction fees" more={<Link to="/mempool">Mempool ›</Link>}>
          <FeeCards fees={mempool?.recommended} />
          <div className="row small muted" style={{ marginTop: 12 }}>
            <span>{num(mempool?.count)} unconfirmed txs</span>
            <span>·</span>
            <span>{mempool ? vbytes(mempool.vsize) : '–'}</span>
            <span className="spacer" />
            <span>min {mempool ? mempool.minFeeRate : '–'} boost/vB</span>
          </div>
        </Card>
      </section>

      <BurnerStrip />

      <div className="quick-links">
        <Link to="/swap" className="quick"><span className="q-icon">💱</span><span><b>Get BSTY</b><span className="dim small">{card ? 'With a card or any coin' : 'From any coin'}</span></span></Link>
        <Link to="/inscribe" className="quick"><span className="q-icon">✍</span><span><b>Inscribe</b><span className="dim small">A photo or a few words, or every field</span></span></Link>
        <Link to="/market" className="quick"><span className="q-icon">🛒</span><span><b>Market</b><span className="dim small">Buy and sell, wallet to wallet</span></span></Link>
        <Link to="/news" className="quick"><span className="q-icon">📰</span><span><b>Live news</b><span className="dim small">On-chain headlines as they are broadcast</span></span></Link>
        <Link to="/explore" className="quick"><span className="q-icon">🔎</span><span><b>Explore</b><span className="dim small">Filter by category, place, metaprotocol, date</span></span></Link>
        <a href={ECO.wallet} target="_blank" rel="noopener" className="quick"><span className="q-icon">💼</span><span><b>GlobalBoost Wallet ↗</b><span className="dim small">Node, miner, Tor and Ordinals on your desktop</span></span></a>
        <a href={ECO.miner} target="_blank" rel="noopener" className="quick"><span className="q-icon">⛏</span><span><b>bsty-miner ↗</b><span className="dim small">The optimized yescrypt miner</span></span></a>
        <a href="https://paperwallet.globalboost.ai" target="_blank" rel="noopener" className="quick"><span className="q-icon">🧾</span><span><b>Paper Wallet ↗</b><span className="dim small">Make an offline BSTY wallet</span></span></a>
      </div>

      <BlockStrip />

      <Card title={<>Live news <span className="live-dot on" /></>} more={<Link to="/news">Open the feed ›</Link>}>
        {!news.data ? <Loading /> : newsItems.length === 0 ? <div className="small dim">No news inscriptions yet.</div> : (
          <div className="home-news">
            {newsItems.map((n) => (
              <div key={n.id} className="home-news-item">
                <div className="row small" style={{ gap: 8 }}>
                  {!n.confirmed && <span className="badge amber">in the mempool</span>}
                  {n.date && <Link to={`/news?dateFrom=${n.date}&dateTo=${n.date}`} className="news-date">{n.date}</Link>}
                  <Link to={`/inscription/${n.id}`} className="dim"><Numbers number={n.number} ordNumber={n.ordNumber} /></Link>
                  <span className="dim"><TimeAgo time={n.genesis.time} /></span>
                </div>
                <Link to={`/inscription/${n.id}`} className="home-news-title">{n.title ?? n.metaprotocol ?? 'Untitled'}</Link>
                <ul className="home-news-events">
                  {n.events.slice(0, 3).map((e, i) => (
                    <li key={i}>
                      {e.category && <Link to={`/news?category=${encodeURIComponent(e.category)}`} className="tag cat">{e.category}</Link>} {e.title}
                    </li>
                  ))}
                  {n.events.length > 3 && <li className="dim">+ {n.events.length - 3} more</li>}
                </ul>
              </div>
            ))}
            {opItems.length > 0 && (
              <div className="home-news-item">
                <div className="small muted" style={{ marginBottom: 4 }}>Latest on-chain messages</div>
                {opItems.map((o) => (
                  <div key={`${o.txid}:${o.vout}`} className="small">
                    <Link to={`/tx/${o.txid}`} className="mono dim">{o.txid.slice(0, 8)}…</Link> {o.text ?? <span className="dim mono">{o.scriptHex.slice(0, 40)}…</span>}
                  </div>
                ))}
                <Link to="/news?tab=messages" className="small">All messages ›</Link>
              </div>
            )}
          </div>
        )}
      </Card>

      <div className="grid grid-4">
        <Stat label="Block height" value={s?.indexedHeight?.toLocaleString() ?? '–'} sub={blocks[0] ? <TimeAgo time={blocks[0].time} /> : null} />
        <Stat label="Difficulty" value={difficulty(s?.difficulty)} sub={s?.avgBlockTime ? `avg block ${duration(s.avgBlockTime)}` : null} />
        <Stat label="Network hashrate" value={hashrate(s?.networkHashps)} sub="yescrypt · estimated" />
        <Stat label="Inscriptions" value={num(s?.counts.inscriptions)} sub={s?.last24h ? `${num(s.last24h.inscriptions)} in the last 24 h` : null} />
        <Stat label="Supply issued" value={<>{bsty(s?.issuedSupply ?? null, { decimals: 0 })} <span className="dim small">BSTY</span></>} sub={s?.currentSubsidy !== undefined ? `block reward ${bsty(s.currentSubsidy)} BSTY` : null} />
        <Stat label="Next halving" value={s?.nextHalving ? `${compact(s.nextHalving.blocksLeft, 1)} blocks` : '–'} sub={s?.nextHalving ? `at height ${s.nextHalving.height.toLocaleString()}` : null} />
        <Stat label="Transactions (24 h)" value={num(s?.last24h?.txs)} sub={s?.last24h ? `fees ${bsty(s.last24h.fees)} BSTY` : null} />
        <Stat label="Taproot" value={s?.taprootActive === null || s?.taprootActive === undefined ? '–' : s.taprootActive ? 'Active' : 'Not active'} sub={s?.taprootActive === false ? 'inscriptions need Taproot' : 'enables inscriptions'} />
      </div>

      <GetBstyCard />

      <div className="grid grid-2">
        <Card title="Latest inscriptions" more={<Link to="/inscriptions">View all ›</Link>}>
          {latest.loading && !latest.data ? <Loading /> : <InscriptionGrid items={latest.data ?? []} small />}
        </Card>
        <div className="grid" style={{ alignContent: 'start' }}>
          <Card title="Latest blocks" more={<Link to="/blocks">View all ›</Link>}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Height</th><th>Mined</th><th className="r">Txs</th><th className="r">Size</th><th className="r">◈</th></tr>
                </thead>
                <tbody>
                  {blocks.slice(0, 6).map((b) => (
                    <tr key={b.hash}>
                      <td><Link to={`/block/${b.height}`}>{b.height.toLocaleString()}</Link></td>
                      <td className="muted"><TimeAgo time={b.time} /></td>
                      <td className="r">{b.txCount.toLocaleString()}</td>
                      <td className="r">{bytes(b.size)}</td>
                      <td className="r">{b.inscriptionCount || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Recent transactions" more={<Link to="/mempool">Mempool ›</Link>}>
            {recent.length === 0 ? (
              <div className="center-msg">No unconfirmed transactions right now.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Transaction</th><th className="r">Amount</th><th className="r">Fee rate</th></tr>
                  </thead>
                  <tbody>
                    {recent.slice(0, 6).map((t) => (
                      <tr key={t.txid}>
                        <td>
                          <Hash value={t.txid} to={`/tx/${t.txid}`} shorten={8} copy={false} /> {t.inscriptions > 0 && <span className="badge red">◈</span>}
                        </td>
                        <td className="r"><Amount boosts={t.value} /></td>
                        <td className="r"><FeeRate rate={t.effectiveFeeRate} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
