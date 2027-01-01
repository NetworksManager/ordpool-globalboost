/**
 * Swapping through SimpleSwap, a swap service run by a third party.
 *
 * The explorer asks SimpleSwap for currencies, estimates and a deposit address
 * (through its own server, which adds the operator's affiliate key) and shows
 * where an exchange stands. It never holds the coins: you send them to the
 * address SimpleSwap gives, and SimpleSwap pays out to the address you typed.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Badge, Card, Copy, ErrorBox, KV, Loading } from './ui';
import { BurnerLink, TrustBadge } from './Burner';
import { api, apiPost } from '../lib/api';
import { useApi } from '../lib/hooks';
import { burnerNetOf, linkOrNull } from '../lib/burner';
import { useBurner, useSite } from '../lib/site';
import {
  currencyId, currencyLabel, fitsPattern, forgetExchange, isFinal, saveExchange, savedExchanges, searchCurrencies, statusInfo,
  type SavedExchange, type SwapCurrency, type SwapEstimate, type SwapExchange,
} from '../lib/swap';

const AMOUNT = /^\d{1,24}(\.\d{1,24})?$/;
const STEPS = ['Deposit', 'Confirmations', 'Exchange', 'Payout', 'Done'];

/** A searchable list of currencies. SimpleSwap has thousands, so the list shows what matches. */
export function CurrencyPicker({ label, list, value, onChange, allowed }: { label: string; list: SwapCurrency[]; value: string; onChange: (id: string) => void; allowed?: Set<string> | null }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const current = list.find((c) => currencyId(c) === value) ?? null;
  const matches = useMemo(() => searchCurrencies(allowed ? list.filter((c) => allowed.has(currencyId(c))) : list, text, 60), [list, text, allowed]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="cur-picker" ref={box}>
      <span className="label">{label}</span>
      <button type="button" className="input cur-button" aria-haspopup="listbox" aria-expanded={open} onClick={() => { setOpen(!open); setText(''); }}>
        {current ? <><strong>{currencyLabel(current)}</strong> <span className="dim">{current.name}</span></> : <span className="dim">Choose a currency</span>}
        <span aria-hidden="true" className="dim">▾</span>
      </button>
      {open && (
        <div className="cur-panel">
          <input className="input" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Search: btc, usdt, litecoin…" aria-label={`Search ${label.toLowerCase()} currency`}
            onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { onChange(currencyId(matches[0])); setOpen(false); } }} />
          <ul role="listbox" aria-label={label}>
            {matches.map((c) => (
              <li key={currencyId(c)} role="option" aria-selected={currencyId(c) === value}>
                <button type="button" onClick={() => { onChange(currencyId(c)); setOpen(false); }}>
                  <strong>{currencyLabel(c)}</strong> <span className="dim">{c.name}</span>{c.isFiat && <Badge tone="navy">card or bank</Badge>}
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className="small dim" style={{ padding: 10 }}>Nothing matches. SimpleSwap does not list BSTY: swap to LTC, BTC or DOGE and trade that for BSTY on the board, or to USDT for the exchange.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** One exchange, followed until it is over. */
export function ExchangeCard({ id, onForget }: { id: string; onForget?: () => void }) {
  const burner = useBurner();
  const [x, setX] = useState<SwapExchange | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    api<SwapExchange>(`/swap/exchanges/${encodeURIComponent(id)}`)
      .then((d) => {
        if (!live) return;
        setX(d);
        setError(null);
        if (!isFinal(d.status)) timer = setTimeout(() => setTick((n) => n + 1), 15_000);
      })
      .catch((err: Error) => {
        if (!live) return;
        setError(err.message);
        timer = setTimeout(() => setTick((n) => n + 1), 30_000);
      });
    return () => { live = false; clearTimeout(timer); };
  }, [id, tick]);

  if (!x) return <div className="exchange-card">{error ? <ErrorBox error={`Exchange ${id}: ${error}`} /> : <Loading lines={3} />}{error && onForget && <button className="btn sm" style={{ marginTop: 8 }} onClick={onForget}>Forget this one</button>}</div>;
  const s = statusInfo(x.status);
  const from = currencyLabel(x.from);
  const to = currencyLabel(x.to);
  const waiting = x.status === 'waiting';
  // The burner's Send screen takes Bitcoin payment links: address and amount filled in, nothing sent until you hold.
  const sats = x.from.ticker === 'btc' && x.from.network === 'btc' && x.from.amount && AMOUNT.test(x.from.amount) ? Math.round(Number(x.from.amount) * 1e8) : null;
  const payLink = sats && x.from.depositAddress ? linkOrNull(() => burner.pay({ chain: 'btc', to: x.from.depositAddress!, amount: sats })) : null;
  return (
    <div className="exchange-card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{x.from.amount ?? '?'} {from} → {x.to.amount ? `about ${x.to.amount} ` : ''}{to}</strong>
        <Badge tone={s.tone}>{s.text}</Badge>
      </div>
      <ol className="track" aria-label="Progress">
        {STEPS.map((name, i) => <li key={name} className={i < s.step || x.status === 'finished' ? 'done' : i === s.step && !isFinal(x.status) ? 'now' : ''}>{name}</li>)}
      </ol>
      {waiting && x.redirectUrl && (
        <div className="notice" style={{ marginTop: 10 }}>
          This one is paid by card or bank. <a href={x.redirectUrl} target="_blank" rel="noopener noreferrer">Continue at the payment provider ↗</a>. It will ask who you are: that is between you and the provider.
        </div>
      )}
      {waiting && !x.redirectUrl && x.from.depositAddress && (
        <div className="pay-box" style={{ marginTop: 10 }}>
          <div className="small muted">Send exactly</div>
          <div className="pay-amount">{x.from.amount} {from} {x.from.amount && <Copy text={x.from.amount} />}</div>
          <div className="small muted" style={{ marginTop: 8 }}>to this address, which belongs to SimpleSwap</div>
          <div className="mono break pay-address">{x.from.depositAddress} <Copy text={x.from.depositAddress} /></div>
          {x.from.depositExtraId && <div className="small" style={{ marginTop: 8 }}><b>Memo or tag (required):</b> <span className="mono">{x.from.depositExtraId}</span> <Copy text={x.from.depositExtraId} /></div>}
          {payLink && <div style={{ marginTop: 10 }}><BurnerLink to={payLink} className="btn sm">Pay from Burner</BurnerLink></div>}
        </div>
      )}
      <KV rows={[
        ['Exchange id', <span key="i" className="row" style={{ justifyContent: 'flex-end', gap: 4 }}><span className="mono">{x.id}</span><Copy text={x.id} /></span>],
        ['Paid out to', <span key="a" className="mono small break">{x.to.address ?? '–'}{x.to.extraId ? ` (memo ${x.to.extraId})` : ''}</span>],
        ...(x.refundAddress ? [['Refund address', <span key="r" className="mono small break">{x.refundAddress}</span>] as [ReactNode, ReactNode]] : []),
        ...(x.to.tx ? [['Payout transaction', <span key="t" className="mono small break">{x.to.tx}</span>] as [ReactNode, ReactNode]] : []),
      ]} />
      <div className="row small muted" style={{ marginTop: 8, justifyContent: 'space-between' }}>
        <span>Keep the id. With it, SimpleSwap's support can find the exchange.</span>
        {onForget && isFinal(x.status) && <button className="btn sm" onClick={onForget}>Remove from this list</button>}
      </div>
      {error && <div className="small amber" style={{ marginTop: 6 }}>Could not refresh just now: {error}</div>}
    </div>
  );
}

export interface SwapPreset { from?: string; to?: string; key?: string }

const SHORTCUTS: { label: string; to: string; why: string }[] = [
  { label: 'To LTC', to: 'ltc:ltc', why: 'then swap LTC for BSTY person to person' },
  { label: 'To BTC', to: 'btc:btc', why: 'then swap BTC for BSTY person to person' },
  { label: 'To DOGE', to: 'doge:doge', why: 'then swap DOGE for BSTY person to person' },
  { label: 'To USDT', to: 'usdt:eth', why: 'then buy BSTY on the exchange' },
];

export function SimpleSwapWidget({ preset, title = 'Swap with SimpleSwap' }: { preset?: SwapPreset; title?: string }) {
  const { site, loaded } = useSite();
  const burner = useBurner();
  const enabled = site.swap.simpleswap.enabled;
  const list = useApi<{ currencies: SwapCurrency[]; fiat: boolean }>(enabled ? '/swap/currencies' : null);
  const currencies = list.data?.currencies ?? [];
  const [from, setFrom] = useState(preset?.from ?? 'btc:btc');
  const [to, setTo] = useState(preset?.to ?? 'ltc:ltc');
  const [amount, setAmount] = useState('');
  const [fixed, setFixed] = useState(false);
  const [addressTo, setAddressTo] = useState('');
  const [extraIdTo, setExtraIdTo] = useState('');
  const [refund, setRefund] = useState('');
  const [estimate, setEstimate] = useState<SwapEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [mine, setMine] = useState<SavedExchange[]>(() => savedExchanges());
  const [track, setTrack] = useState('');

  // A preset from the guide (for example "to USDT") replaces the choice.
  useEffect(() => {
    if (preset?.from) setFrom(preset.from);
    if (preset?.to) setTo(preset.to);
  }, [preset?.key, preset?.from, preset?.to]);

  const fromC = currencies.find((c) => currencyId(c) === from) ?? null;
  const toC = currencies.find((c) => currencyId(c) === to) ?? null;
  const pairs = useApi<{ to: string[] }>(enabled && fromC ? `/swap/pairs?from=${encodeURIComponent(from)}&fixed=${fixed}` : null);
  const allowed = useMemo(() => (pairs.data?.to.length ? new Set(pairs.data.to) : null), [pairs.data]);
  const amountOk = AMOUNT.test(amount.trim()) && Number(amount) > 0;

  useEffect(() => {
    setEstimate(null);
    if (!enabled || !fromC || !toC || !amountOk || from === to) return;
    let live = true;
    setEstimating(true);
    const t = setTimeout(() => {
      api<SwapEstimate>(`/swap/estimate?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&amount=${encodeURIComponent(amount.trim())}&fixed=${fixed}`)
        .then((e) => { if (live) { setEstimate(e); setError(null); } })
        .catch((err: Error) => live && setError(err.message))
        .finally(() => live && setEstimating(false));
    }, 500);
    return () => { live = false; clearTimeout(t); setEstimating(false); };
  }, [enabled, fromC, toC, from, to, amount, amountOk, fixed]);

  const addressFits = addressTo.trim() && toC ? fitsPattern(addressTo.trim(), toC.addressRegex) : null;
  const refundFits = refund.trim() && fromC ? fitsPattern(refund.trim(), fromC.addressRegex) : null;
  const burnerNet = toC ? burnerNetOf(toC.network) : null;
  const ready = !!fromC && !!toC && from !== to && amountOk && !!addressTo.trim() && addressFits !== false && refundFits !== false && !!estimate?.estimatedAmount && understood;

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const x = await apiPost<SwapExchange>('/swap/exchanges', { from, to, amount: amount.trim(), fixed, addressTo: addressTo.trim(), extraIdTo: extraIdTo.trim(), refundAddress: refund.trim(), rateId: fixed ? estimate?.rateId : null });
      setMine(saveExchange({ id: x.id, from, to, amount: amount.trim(), at: Date.now() }));
      setAmount('');
      setUnderstood(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const head = <span className="row" style={{ gap: 8 }}>{title} <TrustBadge kind="third-party" /></span>;
  if (loaded && !enabled) {
    return (
      <Card title={head}>
        <div className="notice">
          Swaps through SimpleSwap are not set up on this explorer yet. You can use <a href="https://simpleswap.io" target="_blank" rel="noopener noreferrer">simpleswap.io ↗</a> directly: it swaps most coins for LTC, BTC, DOGE or USDT without an account. It does not list BSTY, so go on from there with an offer from the board, or with the exchange.
        </div>
        <p className="small dim" style={{ marginBottom: 0 }}>Running this explorer? Set <code>SIMPLESWAP_API_KEY</code> in <code>.env</code> (a key from partners.simpleswap.io) and restart the API. See docs/SWAP.md.</p>
      </Card>
    );
  }
  return (
    <Card title={head} more={<a href="https://simpleswap.io" target="_blank" rel="noopener noreferrer" className="small">simpleswap.io ↗</a>}>
      <p className="small muted" style={{ marginTop: 0 }}>
        SimpleSwap is a separate company. You send coins to an address it gives you, and it sends the other coin to your address. The explorer passes your request on and shows the status; it never holds the coins and cannot reverse a swap.
        SimpleSwap does not list BSTY, so this is the first leg: swap what you have into LTC, BTC, DOGE or USDT, then go on to BSTY.
      </p>
      {list.error ? <ErrorBox error={list.error} /> : !list.data ? <Loading lines={5} /> : (
        <>
          <div className="chips" style={{ marginBottom: 12 }}>
            {SHORTCUTS.filter((s) => currencies.some((c) => currencyId(c) === s.to)).map((s) => (
              <button key={s.to} type="button" className={`chip ${to === s.to ? 'active' : ''}`} title={s.why} onClick={() => setTo(s.to)}>{s.label}</button>
            ))}
          </div>
          <div className="swap-form">
            <CurrencyPicker label="You send" list={currencies} value={from} onChange={setFrom} />
            <label className="field"><span className="label">Amount</span>
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, '').replace(/,/g, ''))} placeholder={estimate?.min ?? '0.00'} />
            </label>
            <CurrencyPicker label="You get" list={currencies} value={to} onChange={setTo} allowed={allowed} />
            <div className="field"><span className="label">About</span>
              <div className="input swap-estimate" aria-live="polite">
                {from === to ? <span className="dim">Choose two different currencies</span> : estimating ? <span className="dim">Asking…</span> : estimate?.estimatedAmount ? <strong>{estimate.estimatedAmount} {toC ? currencyLabel(toC) : ''}</strong> : <span className="dim">{amountOk ? (estimate?.note ?? '–') : 'Enter an amount'}</span>}
              </div>
            </div>
          </div>
          {estimate && (estimate.min || estimate.max) && <div className="small muted" style={{ marginTop: 6 }}>SimpleSwap takes {estimate.min ? `at least ${estimate.min}` : ''}{estimate.min && estimate.max ? ' and ' : ''}{estimate.max ? `at most ${estimate.max}` : ''} {fromC ? currencyLabel(fromC) : ''} for this pair.</div>}
          <div className="row small" style={{ margin: '10px 0' }}>
            <div className="seg" role="group" aria-label="Rate">
              <button type="button" className={!fixed ? 'active' : ''} onClick={() => setFixed(false)}>Floating rate</button>
              <button type="button" className={fixed ? 'active' : ''} onClick={() => setFixed(true)}>Fixed rate</button>
            </div>
            <span className="muted">{fixed ? 'You get the amount shown, if your deposit arrives in time.' : 'The amount follows the market until your deposit is exchanged.'}</span>
          </div>
          <div className="swap-form one">
            <label className="field"><span className="label">Address that receives the {toC ? currencyLabel(toC) : 'coins'}</span>
              <input className="input mono" value={addressTo} onChange={(e) => setAddressTo(e.target.value.trim())} spellCheck={false} placeholder="Your own address, or your deposit address at the exchange" aria-invalid={addressFits === false} />
              {addressFits === false && <span className="field-error">That does not look like {toC ? `a ${currencyLabel(toC)}` : 'an'} address.</span>}
              {burnerNet && <span className="field-hint">Using the burner? <BurnerLink to={burnerNet === 'btc' ? burner.receive('btc') : burner.assets(burnerNet)} className="">Show my burner's {toC!.network.toUpperCase()} address</BurnerLink> and paste it here.</span>}
            </label>
            {toC?.hasExtraId && (
              <label className="field"><span className="label">{toC.extraIdName ?? 'Memo or tag'} of that address</span>
                <input className="input mono" value={extraIdTo} onChange={(e) => setExtraIdTo(e.target.value.trim())} spellCheck={false} placeholder="Needed when the address belongs to an exchange" />
              </label>
            )}
            <label className="field"><span className="label">Refund address for your {fromC ? currencyLabel(fromC) : 'coins'} (recommended)</span>
              <input className="input mono" value={refund} onChange={(e) => setRefund(e.target.value.trim())} spellCheck={false} placeholder="Where your coins go back if the swap cannot be done" aria-invalid={refundFits === false} />
              {refundFits === false && <span className="field-error">That does not look like {fromC ? `a ${currencyLabel(fromC)}` : 'an'} address.</span>}
            </label>
          </div>
          {[...(fromC?.warningsFrom ?? []), ...(toC?.warningsTo ?? [])].length > 0 && (
            <div className="notice warn" style={{ marginTop: 10 }}><ul className="plain-list">{[...(fromC?.warningsFrom ?? []), ...(toC?.warningsTo ?? [])].map((w, i) => <li key={i}>{w}</li>)}</ul></div>
          )}
          <label className="check" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
            I checked the address and its network. A swap sent to a wrong address or network cannot be brought back by anybody.
          </label>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn primary" disabled={!ready || busy} onClick={() => void create()}>{busy ? 'Asking SimpleSwap…' : 'Get a deposit address'}</button>
            <span className="small dim">Nothing is sent by this button. You then send the coins yourself.</span>
          </div>
        </>
      )}
      {error && <div className="notice error" style={{ marginTop: 10 }}>{error}</div>}

      {mine.length > 0 && (
        <>
          <h3 style={{ margin: '18px 0 8px' }}>Your swaps in this browser</h3>
          <div className="exchange-list">
            {mine.map((m) => <ExchangeCard key={m.id} id={m.id} onForget={() => setMine(forgetExchange(m.id))} />)}
          </div>
        </>
      )}
      {enabled && (
        <details className="swap-notes" style={{ marginTop: 14 }}>
          <summary>Follow a swap by its id</summary>
          <form className="row" style={{ flexWrap: 'nowrap', marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); const id = track.trim(); if (/^[A-Za-z0-9_-]{4,64}$/.test(id)) { setMine(saveExchange({ id, from: '', to: '', amount: '', at: Date.now() })); setTrack(''); } }}>
            <input className="input mono" value={track} onChange={(e) => setTrack(e.target.value)} placeholder="Exchange id" spellCheck={false} aria-label="Exchange id" />
            <button className="btn sm" type="submit">Follow</button>
          </form>
        </details>
      )}
    </Card>
  );
}
