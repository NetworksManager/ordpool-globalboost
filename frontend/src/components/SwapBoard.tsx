/**
 * Atomic swaps between BSTY and BTC, LTC or DOGE, person to person.
 *
 * The swap itself happens in GlobalBoost Burner: each side locks its coins on
 * its own chain, one secret opens both locks, and either both sides get what
 * they agreed or both get their own back. The explorer is only the notice
 * board where offers and the answers to them meet. It holds nothing.
 */
import { useEffect, useState } from 'react';
import { Badge, Card, Copy, ErrorBox, Loading, Pager } from './ui';
import { BurnerLink } from './Burner';
import { api, apiPost } from '../lib/api';
import { useApi, useNow } from '../lib/hooks';
import { useBurner } from '../lib/site';
import { linkOrNull } from '../lib/burner';
import {
  BOARD_COINS, OTHER_COINS, coins, forgetOffer, hours, rateText, saveOffer, savedOffers, sides, takerSummary, timeLeft,
  type BoardAnswer, type BoardNet, type BoardOffer, type SavedOffer,
} from '../lib/swap';

type Want = 'buy' | 'sell';

/** What everybody should know before locking anything, said once. */
export function SwapFairness() {
  return (
    <details className="swap-notes">
      <summary>How a swap goes, and what to know before you start</summary>
      <ul className="plain-list">
        <li><b>Either both sides get what they agreed, or both get their own back.</b> Each side locks on its own chain, and one secret opens both locks. No exchange, no custodian, no order book.</li>
        <li><b>Whoever made the offer locks first.</b> Whoever takes it locks only after that lock is on the chain, checked and confirmed.</li>
        <li><b>If the other side walks away, your coins come back, but not at once.</b> With the burner's defaults a taker's lock comes back after 12 hours and a maker's after 24. Swap amounts you can do without for a day.</li>
        <li><b>Come back to the wallet.</b> A browser that is closed cannot collect. After the other side has collected, open the burner again before the refund time it shows you.</li>
        <li><b>The board cannot see whether somebody has the coins.</b> It only knows that the offer is one the burner accepts. The burner checks every lock on its chain before you lock yours.</li>
        <li><b>Both locks carry the same hash,</b> so anybody can match the two halves of a swap across the two chains.</li>
        <li><b>It is a preview.</b> GlobalBoost Burner says so itself: its swaps pass their tests but are still to be proven on the live networks. Start small.</li>
      </ul>
    </details>
  );
}

/** Sends the taker's answer to the maker, through the board. */
function AnswerForm({ offer, onDone }: { offer: BoardOffer; onDone: () => void }) {
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiPost(`/swap/offers/${offer.id}/answers`, { answer });
      setSent(true);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    return <div className="notice">Sent. The maker sees your answer the next time they look at their offer here, and locks first. Keep the burner open on the swap: it tells you when to review your lock.</div>;
  }
  return (
    <div className="offer-answer">
      <ol className="small steps">
        <li>In the burner, press <b>Take this offer</b>. That locks nothing yet.</li>
        <li>The burner then shows <b>Send your answer back</b>. Copy that link and paste it here, so the maker gets it.</li>
      </ol>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input className="input mono" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Paste the answer link from the burner" spellCheck={false} aria-label="Answer link from the burner" />
        <button className="btn sm primary nowrap" disabled={busy || !answer.trim()} onClick={() => void send()}>{busy ? 'Sending…' : 'Send answer'}</button>
      </div>
      {error && <div className="notice error" style={{ marginTop: 8 }}>{error}</div>}
    </div>
  );
}

function OfferRow({ o, onChange }: { o: BoardOffer; onChange: () => void }) {
  const burner = useBurner();
  const now = useNow(30_000);
  const [open, setOpen] = useState(false);
  const t = takerSummary(o);
  const { makerSellsBsty } = sides(o);
  const take = linkOrNull(() => burner.swapOffer(o.offer));
  return (
    <li className="offer-row">
      <div className="offer-main">
        <div className="offer-deal">
          <span className="offer-get">Get <strong>{t.get}</strong></span>
          <span className="offer-pay">for <strong>{t.pay}</strong></span>
        </div>
        <div className="row small muted" style={{ gap: 8 }}>
          <Badge tone={makerSellsBsty ? 'green' : 'navy'}>{makerSellsBsty ? 'sells BSTY' : 'buys BSTY'}</Badge>
          <span>{rateText(o)}</span>
          <span>·</span>
          <span title={new Date(o.expires * 1000).toLocaleString()}>open for {timeLeft(o.expires, now)}</span>
          <span>·</span>
          <span title="If the maker never locks, nothing of yours was locked. If you lock and the maker never collects, yours comes back after this.">your refund after {hours(o.takerWindow)}</span>
          {o.answers > 0 && <><span>·</span><span>{o.answers} {o.answers === 1 ? 'answer' : 'answers'}</span></>}
        </div>
      </div>
      <div className="offer-actions">
        {take && <BurnerLink to={take} className="btn sm primary">Take in Burner</BurnerLink>}
        <button className="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Send my answer'}</button>
      </div>
      {open && <AnswerForm offer={o} onDone={onChange} />}
    </li>
  );
}

/** Open offers, for somebody who wants to take one. */
export function SwapBoard({ initial = 'buy', coin: initialCoin = '' }: { initial?: Want; coin?: BoardNet | '' }) {
  const [want, setWant] = useState<Want>(initial);
  const [coin, setCoin] = useState<BoardNet | ''>(initialCoin);
  const [page, setPage] = useState(0);
  const [tick, setTick] = useState(0);
  // Buying BSTY means taking an offer whose maker gives BSTY.
  const q = new URLSearchParams({ page: String(page), limit: '12', sort: 'rate' });
  q.set(want === 'buy' ? 'give' : 'want', 'bsty');
  if (coin) q.set(want === 'buy' ? 'want' : 'give', coin);
  const list = useApi<{ total: number; items: BoardOffer[] }>(`/swap/offers?${q}`, [tick]);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => setPage(0), [want, coin]);

  return (
    <Card title="Open offers" more={<span className="small muted">from GlobalBoost Burner wallets</span>}>
      <div className="row" style={{ marginBottom: 12 }}>
        <div className="seg" role="group" aria-label="What you want">
          <button type="button" className={want === 'buy' ? 'active' : ''} onClick={() => setWant('buy')}>I want BSTY</button>
          <button type="button" className={want === 'sell' ? 'active' : ''} onClick={() => setWant('sell')}>I have BSTY</button>
        </div>
        <label className="row small muted" style={{ gap: 6 }}>
          {want === 'buy' ? 'and pay with' : 'and want'}
          <select className="input sm" value={coin} onChange={(e) => setCoin(e.target.value as BoardNet | '')}>
            <option value="">BTC, LTC or DOGE</option>
            {OTHER_COINS.map((n) => <option key={n} value={n}>{BOARD_COINS[n].ticker}</option>)}
          </select>
        </label>
      </div>
      {list.error ? <ErrorBox error={list.error} /> : !list.data ? <Loading lines={4} /> : list.data.items.length === 0 ? (
        <div className="center-msg">
          No open offers {want === 'buy' ? 'sell' : 'buy'} BSTY{coin ? ` for ${BOARD_COINS[coin].ticker}` : ''} right now.
          <div className="small" style={{ marginTop: 6 }}>Make the offer yourself below: it stays open for a week, and somebody who wants the other side can take it.</div>
        </div>
      ) : (
        <>
          <ul className="offer-list">{list.data.items.map((o) => <OfferRow key={o.id} o={o} onChange={() => setTick((n) => n + 1)} />)}</ul>
          {list.data.total > 12 && <Pager page={page} hasNext={(page + 1) * 12 < list.data.total} onPage={setPage} total={list.data.total} perPage={12} />}
        </>
      )}
    </Card>
  );
}

/** One of this browser's own offers, with the answers that came in. */
function MyOffer({ saved, onGone }: { saved: SavedOffer; onGone: () => void }) {
  const burner = useBurner();
  const now = useNow(30_000);
  const [data, setData] = useState<(BoardOffer & { items: BoardAnswer[] }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    apiPost<BoardOffer & { items: BoardAnswer[] }>(`/swap/offers/${saved.id}/answers/read`, { token: saved.token })
      .then((d) => { if (live) { setData(d); setError(null); } })
      .catch((err: Error) => live && setError(err.message));
    const t = setTimeout(() => live && setTick((n) => n + 1), 20_000);
    return () => { live = false; clearTimeout(t); };
  }, [saved.id, saved.token, tick]);
  const close = async () => {
    try {
      await apiPost(`/swap/offers/${saved.id}/close`, { token: saved.token });
      setTick((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  if (error && !data) {
    return <li className="offer-row"><div className="offer-main small muted">Offer {saved.id}: {error}</div><div className="offer-actions"><button className="btn sm" onClick={onGone}>Forget</button></div></li>;
  }
  if (!data) return <li className="offer-row"><Loading lines={1} /></li>;
  const ended = !data.open;
  return (
    <li className="offer-row mine">
      <div className="offer-main">
        <div className="offer-deal">
          <span>You give <strong>{coins(data.give.amount)} {data.give.ticker}</strong></span>
          <span className="offer-pay">for <strong>{coins(data.want.amount)} {data.want.ticker}</strong></span>
        </div>
        <div className="row small muted" style={{ gap: 8 }}>
          <Badge tone={ended ? '' : 'green'}>{data.status === 'closed' ? 'taken off the board' : ended ? 'expired' : 'on the board'}</Badge>
          {!ended && <span>open for {timeLeft(data.expires, now)}</span>}
          <span>·</span>
          <span>{data.items.length === 0 ? 'no answers yet' : `${data.items.length} ${data.items.length === 1 ? 'answer' : 'answers'}`}</span>
        </div>
      </div>
      <div className="offer-actions">
        {!ended && <button className="btn sm" onClick={() => void close()}>Take off the board</button>}
        {ended && <button className="btn sm" onClick={onGone}>Forget</button>}
      </div>
      {data.items.length > 0 && (
        <div className="offer-answer">
          <div className="small muted" style={{ marginBottom: 6 }}>Open one answer in the burner that made this offer. It shows you the lock to review, and you lock first. One swap per offer: once you have locked, take the offer off the board.</div>
          <ul className="answer-list">
            {data.items.map((a, i) => {
              const link = a.usable ? linkOrNull(() => burner.swapAnswer(a.answer)) : null;
              return (
                <li key={a.id}>
                  <span className="small">Answer {i + 1} <span className="dim">· {new Date(a.createdAt).toLocaleString()}</span></span>
                  {link ? <BurnerLink to={link} className="btn sm primary">Open in Burner</BurnerLink> : <span className="small dim">too old to start</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {error && <div className="notice error" style={{ marginTop: 8 }}>{error}</div>}
    </li>
  );
}

/** Put an offer made in the burner on the board, and follow your own offers. */
export function MakeOffer({ onPosted }: { onPosted?: () => void }) {
  const burner = useBurner();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mine, setMine] = useState<SavedOffer[]>(() => savedOffers());
  const [fresh, setFresh] = useState<SavedOffer | null>(null);
  const post = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiPost<BoardOffer & { manageToken: string }>('/swap/offers', { offer: text });
      const saved = { id: r.id, token: r.manageToken, hash: r.hash };
      setMine(saveOffer(saved));
      setFresh(saved);
      setText('');
      onPosted?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const restore = async (token: string, id: string) => {
    try {
      const r = await api<BoardOffer>(`/swap/offers/${Number(id)}`);
      setMine(saveOffer({ id: r.id, token: token.trim(), hash: r.hash }));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <Card title="Make your own offer">
      <ol className="market-steps">
        <li>
          <strong>Make the offer in the burner.</strong> Choose what you give and what you want. Creating an offer locks nothing.
          <div className="row" style={{ marginTop: 8 }}>
            <BurnerLink to={burner.newSwap} className="btn sm primary">Make an offer in Burner</BurnerLink>
            <BurnerLink to={burner.fund} className="btn sm">Add funds to the burner</BurnerLink>
          </div>
        </li>
        <li>
          <strong>Put it on the board.</strong> In the burner, press <b>Share the offer</b>, copy the link and paste it here.
          <div className="row" style={{ flexWrap: 'nowrap', marginTop: 8 }}>
            <input className="input mono" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the offer link from the burner" spellCheck={false} aria-label="Offer link from the burner" />
            <button className="btn sm primary nowrap" disabled={busy || !text.trim()} onClick={() => void post()}>{busy ? 'Checking…' : 'Put on the board'}</button>
          </div>
          <div className="small dim" style={{ marginTop: 6 }}>The board lists BSTY against BTC, LTC or DOGE. The offer is public, and so are the two public keys in it.</div>
        </li>
        <li>
          <strong>Open the answer.</strong> When somebody takes your offer, their answer shows up below. Open it in the burner, review your lock and hold to lock.
        </li>
      </ol>
      {error && <div className="notice error" style={{ marginTop: 10 }}>{error}</div>}
      {fresh && (
        <div className="notice" style={{ marginTop: 12 }}>
          <strong>On the board.</strong> This browser remembers the offer. To follow it from another browser, keep its number and manage code:
          <div className="market-command"><pre>{`${fresh.id} ${fresh.token}`}</pre><Copy text={`${fresh.id} ${fresh.token}`} /></div>
        </div>
      )}
      {mine.length > 0 && (
        <>
          <h3 style={{ margin: '18px 0 8px' }}>Your offers</h3>
          <ul className="offer-list">
            {mine.map((s) => <MyOffer key={s.id} saved={s} onGone={() => setMine(forgetOffer(s.id))} />)}
          </ul>
        </>
      )}
      <details className="swap-notes" style={{ marginTop: 14 }}>
        <summary>Follow an offer made in another browser</summary>
        <form className="row" style={{ flexWrap: 'nowrap', marginTop: 8 }} onSubmit={(e) => {
          e.preventDefault();
          const [id, token] = String(new FormData(e.currentTarget).get('code') ?? '').trim().split(/\s+/);
          if (id && token) void restore(token, id);
          e.currentTarget.reset();
        }}>
          <input className="input mono" name="code" placeholder="Offer number and manage code" spellCheck={false} aria-label="Offer number and manage code" />
          <button className="btn sm" type="submit">Follow</button>
        </form>
      </details>
    </Card>
  );
}
