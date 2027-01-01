/**
 * Buying BSTY from the treasury desk, in three steps: say where the BSTY goes
 * (a burner wallet made a moment ago will do), pay with a card or a coin, and
 * the operator sends the BSTY from its own stock.
 *
 * The buyer pays first and trusts the operator to send: the page says so
 * before anything is paid. The payment itself runs through SimpleSwap, to the
 * operator's own address. The explorer writes the order down and watches the
 * chain; it holds no key and sends nothing. See docs/SWAP.md.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Card, Copy, ErrorBox, KV, Loading } from './ui';
import { BurnerLink, TrustBadge } from './Burner';
import { CurrencyPicker } from './SimpleSwapWidget';
import { api, apiPost } from '../lib/api';
import { useApi } from '../lib/hooks';
import { linkOrNull } from '../lib/burner';
import { useBurner, useSite } from '../lib/site';
import { coins, currencyId, currencyLabel, type SwapCurrency } from '../lib/swap';
import { ORDER_STEPS, coinName, contactHref, forgetOrder, looksLikeBstyAddress, orderInfo, orderIsFinal, saveOrder, savedOrders, type DeskOrder, type DeskQuote } from '../lib/treasury';

const AMOUNT = /^\d{1,24}(\.\d{1,24})?$/;

/** How to reach the desk: a link when it is an email address or an https page, plain text otherwise. */
export function DeskContact({ contact }: { contact: string | null | undefined }) {
  if (!contact) return null;
  const href = contactHref(contact);
  return href ? <a href={href} target={href.startsWith('mailto:') ? undefined : '_blank'} rel="noopener noreferrer">{contact}</a> : <span>{contact}</span>;
}

/** One order: what to do now, where it stands, and what came of it. Asks again by itself until it is over. */
export function DeskOrderCard({ id, onForget }: { id: string; onForget?: () => void }) {
  const burner = useBurner();
  const [o, setO] = useState<DeskOrder | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      api<DeskOrder>(`/treasury/orders/${encodeURIComponent(id)}`)
        .then((next) => {
          if (over) return;
          setO(next);
          setError(null);
          if (!orderIsFinal(next.status)) timer = setTimeout(look, 15_000);
        })
        .catch((e: Error) => {
          if (over) return;
          setError(e.message);
          timer = setTimeout(look, 30_000);
        });
    };
    look();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [id]);

  if (!o) return <div className="exchange-card">{error ? <ErrorBox error={error} /> : <Loading lines={3} />}</div>;

  const s = orderInfo(o.status);
  const name = o.desk?.name ?? 'The desk';
  const from = coinName(o.pay.from);
  const intake = coinName(o.intake.currency);
  const amount = o.owed ?? o.estimate;
  const waiting = o.status === 'waiting';
  const sats = o.pay.from === 'btc:btc' && AMOUNT.test(o.pay.amount) ? Math.round(Number(o.pay.amount) * 1e8) : null;
  const payLink = waiting && sats && o.pay.depositAddress ? linkOrNull(() => burner.pay({ chain: 'btc', to: o.pay.depositAddress!, amount: sats })) : null;

  return (
    <div className="exchange-card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{o.pay.amount} {from} → {amount !== null ? `${o.owed === null ? 'about ' : ''}${coins(amount)} BSTY` : 'BSTY'}</strong>
        <Badge tone={s.tone}>{s.text}</Badge>
      </div>
      <ol className="track four" aria-label="Progress">
        {ORDER_STEPS.map((step, i) => <li key={step} className={i < s.step ? 'done' : i === s.step && !s.done ? 'now' : ''}>{step}</li>)}
      </ol>

      {waiting && o.pay.redirectUrl && (
        <div className="pay-box" style={{ marginTop: 10 }}>
          <div className="small muted">Pay {o.pay.amount} {from} at the payment provider. It will ask who you are: that is between you and the provider.</div>
          <div style={{ marginTop: 10 }}><a className="btn primary" href={o.pay.redirectUrl} target="_blank" rel="noopener noreferrer">Pay by card ↗</a></div>
        </div>
      )}
      {waiting && !o.pay.redirectUrl && o.pay.depositAddress && (
        <div className="pay-box" style={{ marginTop: 10 }}>
          <div className="small muted">Send exactly</div>
          <div className="pay-amount">{o.pay.amount} {from} <Copy text={o.pay.amount} /></div>
          <div className="small muted" style={{ marginTop: 8 }}>to this address, which belongs to SimpleSwap</div>
          <div className="mono break pay-address">{o.pay.depositAddress} <Copy text={o.pay.depositAddress} /></div>
          {o.pay.depositExtraId && <div className="small" style={{ marginTop: 8 }}><b>Memo or tag (required):</b> <span className="mono">{o.pay.depositExtraId}</span> <Copy text={o.pay.depositExtraId} /></div>}
          {payLink && <div style={{ marginTop: 10 }}><BurnerLink to={payLink} className="btn sm">Pay from Burner</BurnerLink></div>}
        </div>
      )}
      {waiting && !o.pay.redirectUrl && !o.pay.depositAddress && <div className="notice warn" style={{ marginTop: 10 }}>SimpleSwap does not answer right now, so the place to pay cannot be shown. This page tries again by itself.</div>}

      {o.status === 'paying' && <div className="notice" style={{ marginTop: 10 }}>Your payment is with SimpleSwap, on its way to {name}. Nothing to do but wait; this page follows it.</div>}
      {o.status === 'due' && (
        <div className="notice" style={{ marginTop: 10 }}>
          Your payment has arrived: {o.intake.received ?? '?'} {intake}. {name} now owes you {o.owed !== null ? <b>{coins(o.owed)} BSTY</b> : 'the BSTY for it'} and sends it by hand, usually within {o.desk?.hours ?? 24} hours. This page notices by itself when it is on the chain.
        </div>
      )}
      {o.status === 'sent' && (
        <div className="notice" style={{ marginTop: 10 }}>
          Done. The BSTY is at your address.
          <div className="row" style={{ marginTop: 8 }}>
            <Link className="btn sm primary" to="/inscribe">Inscribe something</Link>
            <Link className="btn sm" to="/market">Browse the market</Link>
            <BurnerLink to={burner.home} className="btn sm">Open the burner</BurnerLink>
          </div>
        </div>
      )}
      {o.status === 'failed' && <div className="notice warn" style={{ marginTop: 10 }}>The payment did not complete at SimpleSwap ({o.pay.exchangeStatus}), so nothing reached the desk and nothing is owed. If money left your account, SimpleSwap's support finds it with the exchange id below.</div>}
      {o.status === 'cancelled' && <div className="notice warn" style={{ marginTop: 10 }}>{name} cancelled this order{o.note ? <>: <b>{o.note}</b></> : '.'} {o.desk?.contact && <>Write to <DeskContact contact={o.desk.contact} /> with the order id.</>}</div>}

      <KV rows={[
        ['Order id', <span key="i" className="row" style={{ justifyContent: 'flex-end', gap: 4 }}><span className="mono">{o.id}</span><Copy text={o.id} /></span>],
        ['BSTY goes to', <Link key="a" className="mono small break" to={`/address/${o.address}`}>{o.address}</Link>],
        ['Desk price', <span key="r">1 {intake} = {o.rate} BSTY</span>],
        ...(o.payout ? [['Sent in', <Link key="t" className="mono small break" to={`/tx/${o.payout.txid}`}>{o.payout.txid}</Link>] as [ReactNode, ReactNode]] : []),
        ['SimpleSwap exchange', <span key="x" className="row" style={{ justifyContent: 'flex-end', gap: 4 }}><span className="mono small">{o.pay.exchangeId}</span><Copy text={o.pay.exchangeId} /></span>],
        ...(o.note && o.status !== 'cancelled' ? [['Note from the desk', <span key="n">{o.note}</span>] as [ReactNode, ReactNode]] : []),
      ]} />
      <div className="row small muted" style={{ marginTop: 8, justifyContent: 'space-between' }}>
        <span>Keep the order id. {o.desk?.contact ? <>Questions go to <DeskContact contact={o.desk.contact} />.</> : null}</span>
        {onForget && orderIsFinal(o.status) && <button className="btn sm" onClick={onForget}>Remove from this list</button>}
      </div>
      {error && <div className="small amber" style={{ marginTop: 6 }}>Could not refresh just now: {error}</div>}
    </div>
  );
}

export function TreasuryDesk({ start = 'card', order: linked }: { start?: 'card' | 'coin'; /** An order id from a link (/swap?order=…): shown with the ones made here. */ order?: string | null }) {
  const { site } = useSite();
  const burner = useBurner();
  const desk = site.swap.treasury;
  const on = desk.enabled;
  const list = useApi<{ currencies: SwapCurrency[] }>(on && desk.open ? '/swap/currencies' : null);
  const [address, setAddress] = useState('');
  const [how, setHow] = useState<'card' | 'coin'>(on && !desk.card ? 'coin' : start);
  const [from, setFrom] = useState('');
  const [amount, setAmount] = useState('');
  const [refund, setRefund] = useState('');
  const [quote, setQuote] = useState<DeskQuote | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orders, setOrders] = useState<string[]>(() => (linked ? saveOrder(linked) : savedOrders()));

  const intake = on ? desk.intake : '';
  const choices = useMemo(() => (list.data?.currencies ?? []).filter((c) => (how === 'card' ? c.isFiat : !c.isFiat && currencyId(c) !== intake)), [list.data, how, intake]);
  // A sensible first choice: dollars for a card, bitcoin for a coin.
  useEffect(() => {
    if (!choices.length || choices.some((c) => currencyId(c) === from)) return;
    const first = choices.find((c) => c.ticker === (how === 'card' ? 'usd' : 'btc')) ?? choices[0];
    setFrom(currencyId(first));
  }, [choices, from, how]);
  // A desk that takes coins only never opens on the card.
  const cards = on && desk.card;
  useEffect(() => setHow(cards ? start : 'coin'), [start, cards]);

  const amountOk = AMOUNT.test(amount.trim()) && Number(amount) > 0;
  useEffect(() => {
    setQuote(null);
    if (!on || !desk.open || !from || !amountOk) return;
    const ctl = new AbortController();
    setAsking(true);
    const timer = setTimeout(() => {
      api<DeskQuote>(`/treasury/quote?from=${encodeURIComponent(from)}&amount=${encodeURIComponent(amount.trim())}`, ctl.signal)
        .then((q) => setQuote(q))
        .catch((e: Error) => !ctl.signal.aborted && setQuote({ from, amount, intake: { currency: intake, amount: null }, rate: '', bsty: null, min: null, max: null, problem: e.message }))
        .finally(() => !ctl.signal.aborted && setAsking(false));
    }, 450);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [on, desk, from, amount, amountOk, intake]);

  if (!on) return <Card><p className="muted" style={{ margin: 0 }}>The treasury desk is not open on this explorer.</p></Card>;

  const fromC = choices.find((c) => currencyId(c) === from) ?? null;
  const addressOk = looksLikeBstyAddress(address);
  const ready = addressOk && amountOk && !!fromC && !!quote && !quote.problem && quote.bsty !== null && !busy;
  const intakeName = coinName(desk.intake);

  const order = async () => {
    setBusy(true);
    setError(null);
    try {
      const made = await apiPost<DeskOrder>('/treasury/orders', { from, amount: amount.trim(), address: address.trim(), refundAddress: how === 'coin' ? refund.trim() : '' });
      setOrders(saveOrder(made.id));
      setAmount('');
      document.getElementById('desk-orders')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card title={<span className="row" style={{ gap: 8 }}>Buy BSTY from the {desk.name} treasury <TrustBadge kind="desk" /></span>}>
        <p className="small muted" style={{ marginTop: 0 }}>
          {desk.name} keeps a stock of BSTY and sells from it. You pay with {desk.card ? 'a card or ' : ''}a coin; the payment runs through SimpleSwap and reaches {desk.name} as {intakeName}. Then {desk.name} sends the BSTY to your address, by hand, usually within {desk.hours} hours.
        </p>
        <div className="notice warn small">
          <b>You pay first.</b> Between your payment arriving and the BSTY going out, you trust {desk.name} to send it. This explorer only keeps the order and watches the chain for the payment to you: it holds no key and sends nothing. The other ways on this page need less trust and more steps.
        </div>
        <div className="row small" style={{ marginTop: 10, gap: 18, flexWrap: 'wrap' }}>
          <span><span className="muted">Desk price</span> <b>1 {intakeName} = {desk.rate} BSTY</b></span>
          {(desk.min || desk.max) && <span><span className="muted">One order</span> <b>{desk.min ? `from ${desk.min}` : ''}{desk.min && desk.max ? ' ' : ''}{desk.max ? `up to ${desk.max}` : ''} {intakeName}</b></span>}
          {desk.contact && <span><span className="muted">Desk</span> <DeskContact contact={desk.contact} /></span>}
        </div>

        {!desk.open && <div className="notice" style={{ marginTop: 12 }}><b>{desk.name} takes no new orders at the desk right now.</b> Orders already made go on as before and are below. The other ways on this page are open.</div>}
        {desk.open && <ol className="guide-steps desk-steps">
          <li>
            <strong>1. Where should the BSTY go?</strong>
            <div className="small muted">A burner wallet is made in one tap and is yours alone: its key never leaves your browser. Open it, choose Receive, copy the BSTY address and paste it here. Any other GlobalBoost address works too.</div>
            <div className="swap-form one">
              <label className="field"><span className="label">Your BSTY address</span>
                <input className="input mono" value={address} onChange={(e) => setAddress(e.target.value.trim())} placeholder="gb1…" spellCheck={false} autoComplete="off" aria-invalid={address && !addressOk ? true : undefined} />
              </label>
            </div>
            {address && !addressOk && <div className="field-error">That does not look like a GlobalBoost address. It starts with gb1.</div>}
            <div className="row" style={{ marginTop: 8 }}>
              <BurnerLink to={burner.receive('bsty')} className="btn sm primary">Create a burner wallet and show its address</BurnerLink>
            </div>
          </li>
          <li>
            <strong>2. Pay</strong>
            {list.error ? <ErrorBox error={list.error} /> : !list.data ? <Loading lines={2} /> : (
              <>
                <div className="chips" style={{ margin: '6px 0 10px' }}>
                  {desk.card && <button type="button" className={`chip ${how === 'card' ? 'active' : ''}`} onClick={() => setHow('card')}>With a card or bank account</button>}
                  <button type="button" className={`chip ${how === 'coin' ? 'active' : ''}`} onClick={() => setHow('coin')}>With a coin</button>
                </div>
                {choices.length === 0 ? <p className="small muted">SimpleSwap lists nothing to pay with this way right now.</p> : (
                  <div className="swap-form">
                    <CurrencyPicker label="You pay with" list={choices} value={from} onChange={setFrom} />
                    <label className="field"><span className="label">Amount</span>
                      <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, '').replace(/,/g, ''))} placeholder={quote?.min ?? (how === 'card' ? '50' : '0.00')} />
                    </label>
                  </div>
                )}
                <div className="desk-quote" aria-live="polite">
                  {!amountOk ? <span className="dim">Type an amount to see what it buys.</span>
                    : asking || !quote ? <span className="dim">Asking…</span>
                    : quote.problem ? <span className="amber">{quote.problem.replace(/[.!?]?$/, '.')}{quote.min ? ` SimpleSwap takes at least ${quote.min} ${fromC ? currencyLabel(fromC) : ''}.` : ''}</span>
                    : <span>About <b>{quote.intake.amount} {intakeName}</b> reaches the desk, which is about <b className="desk-bsty">{quote.bsty !== null ? coins(quote.bsty) : '?'} BSTY</b> for you.</span>}
                </div>
                <div className="small muted">An estimate: the swap's rate floats until your payment is in, and what you get follows what arrives at the desk. The desk price is fixed for your order once you start it.</div>
                {how === 'coin' && (
                  <div className="swap-form one" style={{ marginTop: 8 }}>
                    <label className="field"><span className="label">Refund address for your coin (recommended)</span>
                      <input className="input mono" value={refund} onChange={(e) => setRefund(e.target.value.trim())} placeholder="Where SimpleSwap sends your coin back if the swap fails" spellCheck={false} autoComplete="off" />
                    </label>
                  </div>
                )}
              </>
            )}
          </li>
          <li>
            <strong>3. {desk.name} sends your BSTY</strong>
            <div className="small muted">Start the order and {how === 'card' ? 'the payment provider opens' : 'you get an address to send your coin to'}. When the payment has reached the desk, the BSTY goes out to your address and this page shows the transaction.</div>
            {error && <ErrorBox error={error} />}
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn primary" disabled={!ready} onClick={() => void order()}>{busy ? 'Starting…' : how === 'card' ? 'Start the order and pay by card' : 'Start the order'}</button>
              {!addressOk && <span className="small dim">First the address in step 1.</span>}
            </div>
          </li>
        </ol>}
      </Card>

      <div id="desk-orders">
        {orders.length > 0 && (
          <Card title="Your orders at the desk">
            <div className="exchange-list">
              {orders.map((id) => <DeskOrderCard key={id} id={id} onForget={() => setOrders(forgetOrder(id))} />)}
            </div>
            <p className="small dim" style={{ marginBottom: 0 }}>Orders are remembered in this browser only. The order id is the way back to an order from anywhere else: <span className="mono">/swap?order=…</span></p>
          </Card>
        )}
      </div>
    </>
  );
}
