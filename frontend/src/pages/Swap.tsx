/**
 * Get BSTY. The ways, each labelled with whom it asks you to trust, and a
 * short finder that puts them in order for what you have: the treasury desk
 * (when the operator runs one) for a card and for the fewest steps, the swap
 * board for nobody in between, SimpleSwap for any other coin. An exchange is
 * there too, folded away at the end as an optional way. The explorer holds a
 * key or a coin in none of them. See docs/SWAP.md.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card } from '../components/ui';
import { BurnerLink, BurnerStrip, TrustBadge } from '../components/Burner';
import { MakeOffer, SwapBoard, SwapFairness } from '../components/SwapBoard';
import { SimpleSwapWidget, type SwapPreset } from '../components/SimpleSwapWidget';
import { BstyMarketCard } from '../components/BstyMarket';
import { TreasuryDesk } from '../components/TreasuryDesk';
import { useTitle } from '../lib/hooks';
import { useBurner, useSite, type Trust } from '../lib/site';
import { isBoardNet, plansFor, type Have, type Via } from '../lib/swap';
import { ECO } from '../lib/links';

const HAVES: [Have, string][] = [['btc', 'Bitcoin'], ['ltc', 'Litecoin'], ['doge', 'Dogecoin'], ['usdt', 'USDT'], ['other', 'Another coin'], ['card', 'A card or bank account']];
const VIAS: Via[] = ['desk', 'atomic', 'simpleswap', 'biconomy'];
const ORDER_ID = /^[A-Za-z0-9_-]{16,32}$/;
const STEPS_KEY = 'ordpool.swap.exchange-steps';

function readSteps(): boolean[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STEPS_KEY) ?? '[]');
    return Array.isArray(v) ? v.map(Boolean) : [];
  } catch {
    return [];
  }
}

function Step({ done, onTick, title, children }: { done: boolean; onTick: (v: boolean) => void; title: string; children: ReactNode }) {
  return (
    <li className={done ? 'done' : ''}>
      <label className="check"><input type="checkbox" checked={done} onChange={(e) => onTick(e.target.checked)} /> <strong>{title}</strong></label>
      <div className="small muted">{children}</div>
    </li>
  );
}

/** The way through the exchange, as a list to tick off. The ticks stay in this browser. */
function ExchangeSteps({ onGetUsdt }: { onGetUsdt: () => void }) {
  const { site } = useSite();
  const burner = useBurner();
  const [done, setDone] = useState<boolean[]>(readSteps);
  const tick = (i: number) => (v: boolean) => {
    const next = [0, 1, 2, 3].map((k) => (k === i ? v : !!done[k]));
    setDone(next);
    try { localStorage.setItem(STEPS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  };
  const tradeUrl = site.swap.biconomy.tradeUrl;
  return (
    <Card title="Step by step">
      <ol className="guide-steps">
        <Step done={!!done[0]} onTick={tick(0)} title="Open an account at Biconomy">
          The exchange decides who can trade and may ask who you are. <a href="https://www.biconomy.com" target="_blank" rel="noopener noreferrer">biconomy.com ↗</a>
        </Step>
        <Step done={!!done[1]} onTick={tick(1)} title="Get USDT into it">
          On Biconomy, open the USDT deposit page and note the address <b>and the network</b> it is for. Then send USDT there, or swap another coin into USDT on that same network.
          <div className="row" style={{ marginTop: 6 }}><button className="btn sm" onClick={onGetUsdt}>Swap another coin into USDT</button></div>
          <div className="small amber" style={{ marginTop: 6 }}>USDT lives on several networks. The network you send on has to be the one the deposit address is for, or the coins are lost.</div>
        </Step>
        <Step done={!!done[2]} onTick={tick(2)} title="Buy BSTY on the BSTY/USDT market">
          A limit order at a price you choose usually does better than buying at market on a quiet book.
          {tradeUrl && <div className="row" style={{ marginTop: 6 }}><a className="btn sm" href={tradeUrl} target="_blank" rel="noopener noreferrer">Open BSTY/USDT on Biconomy ↗</a></div>}
        </Step>
        <Step done={!!done[3]} onTick={tick(3)} title="Withdraw the BSTY to your own address">
          Coins on an exchange are a promise from the exchange. Withdraw to an address whose key you hold: a gb1… address of the burner or of the GlobalBoost Wallet.
          <div className="row" style={{ marginTop: 6 }}><BurnerLink to={burner.receive('bsty')} className="btn sm">Show my burner's BSTY address</BurnerLink></div>
        </Step>
      </ol>
      <p className="small dim" style={{ marginBottom: 0 }}>
        The explorer does not place orders for you. That would take your exchange API key and secret, and a page like this one should never have them. It shows the price and the way; you trade in your own account.
      </p>
    </Card>
  );
}

export function SwapPage() {
  useTitle('Get BSTY');
  const { site } = useSite();
  const burner = useBurner();
  const [params, setParams] = useSearchParams();
  const treasury = site.swap.treasury;
  // A desk that is closed for now keeps its place on the page, for the orders already made, but is not suggested.
  const deskName = treasury.enabled ? treasury.name : null;
  const desk = treasury.enabled && treasury.open ? { name: treasury.name, intake: treasury.intake, card: treasury.card } : null;
  const on = { board: site.swap.board.enabled, simpleswap: site.swap.simpleswap.enabled, fiat: site.swap.simpleswap.fiat, biconomy: site.swap.biconomy.enabled, desk };
  // A link to one order (/swap?order=…) opens the desk on it.
  const order = ORDER_ID.test(params.get('order') ?? '') ? params.get('order') : null;
  const asked = params.get('via') ?? (order ? 'desk' : null);
  // The desk first when there is one, then the board. The exchange is never where the page starts.
  const first: Via = desk ? 'desk' : on.board ? 'atomic' : 'simpleswap';
  const via: Via = VIAS.includes(asked as Via) && (asked !== 'desk' || !!deskName) ? (asked as Via) : first;
  const main: Via = via === 'biconomy' ? first : via;
  const [deskStart, setDeskStart] = useState<'card' | 'coin'>('card');
  const have = HAVES.find(([h]) => h === params.get('have'))?.[0] ?? null;
  const [preset, setPreset] = useState<SwapPreset | undefined>(params.get('to') ? { to: params.get('to')!, key: 'link' } : undefined);

  // A link that names a way (from the dashboard, say), and "Start here" in the finder, bring that way into view. Choosing a tab does not move the page.
  const [bring, setBring] = useState(asked ? 1 : 0);
  const go = (next: Via, patch: Record<string, string | null> = {}, show = false) => {
    const p = new URLSearchParams(params);
    p.set('via', next);
    for (const [k, v] of Object.entries(patch)) { if (v === null) p.delete(k); else p.set(k, v); }
    setParams(p, { replace: true });
    if (show) setBring((n) => n + 1);
  };
  const toSimpleSwap = (to: string) => {
    setPreset({ to, key: `${to}:${Date.now()}` });
    go('simpleswap', {}, true);
  };
  const toDesk = (pay: 'card' | 'coin') => {
    setDeskStart(pay);
    go('desk', {}, true);
  };
  useEffect(() => {
    if (bring) document.getElementById(via === 'biconomy' ? 'swap-exchange' : 'swap-way')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [bring]);

  const plans = have ? plansFor(have, on) : [];
  const ways: { via: Via; trust: Trust; title: string; text: string; show: boolean }[] = [
    { via: 'desk', trust: 'desk', title: `${desk?.card ? 'A card or any coin' : 'Any coin'}: buy from the ${deskName ?? ''} treasury`, text: desk ? `The fewest steps. You pay, and ${desk.name} sends BSTY from its own stock to your burner wallet.` : 'Closed for new orders right now. Orders already made are here.', show: !!deskName },
    { via: 'atomic', trust: 'trustless', title: 'Swap BTC, LTC or DOGE for BSTY', text: 'Person to person, with hash-timelocks, in the GlobalBoost Burner wallet. Nobody holds anything in between.', show: on.board },
    { via: 'simpleswap', trust: 'third-party', title: `Any coin${on.fiat ? ' or a card' : ''}, through SimpleSwap`, text: 'A swap service turns what you have into LTC, BTC, DOGE or USDT. You trust it with the coins you send it.', show: true },
  ];

  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">Get BSTY</span>
          <h1>{desk?.card ? 'From a card or any coin to BSTY' : 'From any coin to BSTY'}</h1>
          <p className="muted small" style={{ margin: 0, maxWidth: 820 }}>
            BSTY pays for inscriptions and for what is on the <Link to="/market">market</Link>. {desk ? `The shortest way is to buy it from the ${desk.name} treasury${desk.card ? ', with a card if you like' : ''}. ` : ''}Each way here says whom it asks you to trust, and the explorer holds a key or a coin in none of them.
          </p>
        </div>
        <div className="nav-arrows"><BurnerLink to={burner.home} className="btn primary">Create a burner wallet</BurnerLink></div>
      </div>

      <Card title="What do you have?">
        <div className="chips">
          {HAVES.filter(([h]) => h !== 'card' || on.fiat).map(([h, label]) => (
            <button key={h} type="button" className={`chip ${have === h ? 'active' : ''}`} onClick={() => go(via, { have: have === h ? null : h })}>{label}</button>
          ))}
        </div>
        {have && (
          plans.length === 0 ? <p className="small muted" style={{ marginBottom: 0 }}>None of the ways is switched on for that on this explorer right now.</p> : (
            <ol className="plan-list">
              {plans.map((p, i) => (
                <li key={i}>
                  <div className="row" style={{ gap: 8 }}>
                    <strong>{p.title}</strong>
                    {i === 0 && plans.length > 1 && !p.optional && <span className="badge red">suggested</span>}
                    {p.via === 'desk' && <TrustBadge kind="desk" />}
                  </div>
                  <ol className="small muted">{p.steps.map((s, k) => <li key={k}>{s}</li>)}</ol>
                  <button className="btn sm" onClick={() => (p.via === 'desk' ? toDesk(p.pay ?? 'card') : p.swapTo ? toSimpleSwap(p.swapTo) : go(p.via, isBoardNet(have) ? { coin: have } : {}, true))}>Start here</button>
                </li>
              ))}
            </ol>
          )
        )}
      </Card>

      <div className="route-grid" role="tablist" aria-label="Ways to get BSTY">
        {ways.filter((w) => w.show).map((w) => (
          <button key={w.via} role="tab" aria-selected={main === w.via} className={`route ${main === w.via ? 'active' : ''}`} onClick={() => go(w.via)}>
            <span className="row" style={{ gap: 8, justifyContent: 'space-between' }}><strong>{w.title}</strong><TrustBadge kind={w.trust} /></span>
            <span className="small muted">{w.text}</span>
          </button>
        ))}
      </div>

      <div id="swap-way" className="swap-way">
        {main === 'desk' && <TreasuryDesk start={deskStart} order={order} />}

        {main === 'atomic' && (
          on.board ? (
            <>
              <BurnerStrip title="Atomic swaps happen in the burner wallet" actions={<><BurnerLink to={burner.home} className="btn primary">Open the burner</BurnerLink><BurnerLink to={burner.swaps} className="btn">Its swaps</BurnerLink></>}>
                One key in your browser has an address on GlobalBoost, Bitcoin, Litecoin and Dogecoin. Put in what you want to swap, then take an offer below or make your own. The explorer is the notice board; the coins never leave the two wallets and their chains.
              </BurnerStrip>
              <SwapBoard key={params.get('coin') ?? ''} coin={isBoardNet(params.get('coin')) && params.get('coin') !== 'bsty' ? (params.get('coin') as 'btc' | 'ltc' | 'doge') : ''} />
              <MakeOffer />
              <Card><SwapFairness /></Card>
            </>
          ) : <Card><p className="muted" style={{ margin: 0 }}>The swap board is turned off on this explorer. Two people can still swap in the burner by sending each other the offer link.</p></Card>
        )}

        {main === 'simpleswap' && (
          <>
            <SimpleSwapWidget preset={preset} />
            <Card title="Then go on to BSTY">
              <div className="get-bsty">
                {on.board && <button type="button" className="get-way" onClick={() => go('atomic', {}, true)}><span className="row" style={{ gap: 8 }}><b>With LTC, BTC or DOGE</b> <TrustBadge kind="trustless" /></span><span className="small dim">Take an offer from the board, or make your own, in the burner wallet.</span></button>}
                {desk && <button type="button" className="get-way" onClick={() => toDesk('coin')}><span className="row" style={{ gap: 8 }}><b>Or skip this step</b> <TrustBadge kind="desk" /></span><span className="small dim">The {desk.name} treasury takes your coin as it is and sends BSTY.</span></button>}
              </div>
              {on.biconomy && <p className="small dim" style={{ marginBottom: 0 }}>With USDT there is also an exchange: <button type="button" className="link-btn" onClick={() => go('biconomy', {}, true)}>the optional way at the end of this page</button>.</p>}
            </Card>
          </>
        )}
      </div>

      {on.biconomy && (
        <details id="swap-exchange" className="optional-way" open={via === 'biconomy'} onToggle={(e) => { const open = (e.target as HTMLDetailsElement).open; if (open !== (via === 'biconomy')) go(open ? 'biconomy' : first); }}>
          <summary>
            <span className="row" style={{ gap: 8 }}><strong>Optional: buy on an exchange</strong> <TrustBadge kind="exchange" /> <span className="badge">the longest way</span></span>
            <span className="small muted">Biconomy lists BSTY against USDT. It needs an account there, a deposit, an order and a withdrawal. Shown for those who trade on exchanges anyway, and as a price to compare with.</span>
          </summary>
          <div className="swap-way">
            <BstyMarketCard />
            <ExchangeSteps onGetUsdt={() => toSimpleSwap('usdt:eth')} />
          </div>
        </details>
      )}

      <div className="grid grid-2">
        <Card title="You have BSTY. Now what?">
          <div className="col-links">
            <Link to="/inscribe">Put a photo or a few words on the chain ›</Link>
            <Link to="/market">Buy a GlobalBoost Ordinal ›</Link>
            <BurnerLink to={burner.mint} className="">Create an inscription in the burner</BurnerLink>
          </div>
        </Card>
        <Card title="Or mine it">
          <p className="small muted" style={{ marginTop: 0 }}>BSTY is proof of work (yescrypt) and still mined on ordinary processors. The GlobalBoost Wallet has a full node and the optimized miner built in: nothing else to install.</p>
          <div className="row">
            <a className="btn sm" href={ECO.wallet} target="_blank" rel="noopener">GlobalBoost Wallet ↗</a>
            <a className="btn sm" href={ECO.miner} target="_blank" rel="noopener">bsty-miner ↗</a>
          </div>
        </Card>
      </div>
      <p className="small dim" style={{ margin: 0 }}>
        Nothing here is advice about money. Prices move, swaps can fail, and coins sent to a wrong address are gone. What this explorer sees and keeps when you use this page is on the <Link to="/privacy">privacy page</Link>.
      </p>
    </>
  );
}
