/**
 * The desk page, for whoever runs the treasury desk: what has been paid for
 * and is waiting for its BSTY, with a button that opens the treasury's burner
 * wallet on the payment, amount and address filled in.
 *
 * It opens with the desk token (TREASURY_ADMIN_TOKEN on the server), which is
 * kept for this tab only. Nothing is sent from here: the BSTY leaves from the
 * operator's own wallet, and the explorer marks an order as sent when it sees
 * the payment on the chain. See docs/SWAP.md.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Card, Copy, ErrorBox, Loading } from '../components/ui';
import { BurnerLink } from '../components/Burner';
import { API_BASE, ApiError } from '../lib/api';
import { linkOrNull } from '../lib/burner';
import { useTitle } from '../lib/hooks';
import { useBurner, useSite } from '../lib/site';
import { coins } from '../lib/swap';
import { coinName, orderInfo, type DeskOrder } from '../lib/treasury';

interface DeskList {
  desk: { name: string; intake: string; address: string; rate: string; hours: number };
  due: { orders: number; boosts: number };
  orders: DeskOrder[];
}

const TOKEN_KEY = 'ordpool.desk.token';

function readToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

async function desk<T>(path: string, token: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}/api/v1/treasury/desk${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, json?.error ?? `${res.status} ${res.statusText}`);
  return json as T;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function OrderRow({ o, token, onChange }: { o: DeskOrder; token: string; onChange: () => void }) {
  const burner = useBurner();
  const s = orderInfo(o.status);
  const [txid, setTxid] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const payLink = o.status === 'due' && o.owed !== null ? linkOrNull(() => burner.pay({ chain: 'bsty', to: o.address, amount: o.owed!, memo: `Order ${o.id}` })) : null;
  const act = async (path: string, body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await desk(`/orders/${encodeURIComponent(o.id)}${path}`, token, body);
      setTxid('');
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    const note = window.prompt('A line for the buyer saying why this order is cancelled (they see it on their order):', '');
    if (note !== null) void act('/cancel', { note });
  };
  return (
    <div className={`exchange-card desk-order ${o.status === 'due' ? 'due' : ''}`}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{o.owed !== null ? `${coins(o.owed)} BSTY` : o.estimate !== null ? `about ${coins(o.estimate)} BSTY` : 'Amount not known'}</strong>
        <Badge tone={s.tone}>{s.text}</Badge>
      </div>
      <div className="small muted">
        {when(o.createdAt)} · paid with {o.pay.amount} {coinName(o.pay.from)} · {o.intake.received ? <>arrived: <b>{o.intake.received} {coinName(o.intake.currency)}</b></> : <>expected: {o.intake.expected ?? '?'} {coinName(o.intake.currency)}</>} · at {o.rate} BSTY each
      </div>
      <div className="mono small break" style={{ marginTop: 6 }}>{o.address} <Copy text={o.address} /></div>
      <div className="small dim">Order <span className="mono">{o.id}</span> · SimpleSwap exchange <span className="mono">{o.pay.exchangeId}</span> ({o.pay.exchangeStatus})</div>
      {o.payout && <div className="small" style={{ marginTop: 4 }}>Sent in <Link className="mono" to={`/tx/${o.payout.txid}`}>{o.payout.txid.slice(0, 16)}…</Link></div>}
      {o.note && <div className="small amber" style={{ marginTop: 4 }}>Note: {o.note}</div>}
      {o.status === 'due' && (
        <>
          {o.owed === null && <div className="notice warn small" style={{ marginTop: 8 }}>SimpleSwap did not say how much arrived. Look at the treasury's {coinName(o.intake.currency)} wallet, work out the BSTY at the order's price, send it, and name the transaction below.</div>}
          <div className="row" style={{ marginTop: 10 }}>
            {payLink && <BurnerLink to={payLink} className="btn primary sm">Pay from the treasury burner</BurnerLink>}
            {o.owed !== null && <span className="small muted">Send exactly {coins(o.owed)} BSTY: the order is then marked as sent by itself, one block later. <Copy text={(o.owed / 1e8).toFixed(8).replace(/\.?0+$/, '')} /></span>}
          </div>
        </>
      )}
      {o.status !== 'sent' && (
        <div className="row" style={{ marginTop: 8 }}>
          <input className="input mono small" style={{ flex: 1, minWidth: 180 }} value={txid} onChange={(e) => setTxid(e.target.value.trim())} placeholder="Paid another amount? Transaction id of the payment" spellCheck={false} aria-label="Transaction id of the payment" />
          <button className="btn sm" disabled={busy || !/^[0-9a-fA-F]{64}$/.test(txid)} onClick={() => void act('/sent', { txid })}>Mark as sent</button>
          {o.status !== 'cancelled' && <button className="btn sm" disabled={busy} onClick={cancel}>Cancel</button>}
        </div>
      )}
      {error && <div className="small amber" style={{ marginTop: 6 }}>{error}</div>}
    </div>
  );
}

export function DeskPage() {
  useTitle('Treasury desk');
  const { site, loaded } = useSite();
  const [token, setToken] = useState(readToken);
  const [typed, setTyped] = useState('');
  const [list, setList] = useState<DeskList | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!token) return;
    desk<DeskList>('/orders', token)
      .then((l) => {
        setList(l);
        setError(null);
      })
      .catch((e: ApiError) => {
        setError(e.message);
        // A wrong token is forgotten, so the page asks again.
        if (e.status === 401) {
          try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
          setToken('');
          setList(null);
        }
      });
  }, [token]);
  useEffect(() => {
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  const open = () => {
    const t = typed.trim();
    if (!t) return;
    try { sessionStorage.setItem(TOKEN_KEY, t); } catch { /* private mode: it lasts until the page is reloaded */ }
    setTyped('');
    setError(null);
    setToken(t);
  };
  const close = () => {
    try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
    setToken('');
    setList(null);
  };

  const on = site.swap.treasury.enabled;
  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">For the operator</span>
          <h1>Treasury desk</h1>
          <p className="muted small" style={{ margin: 0, maxWidth: 820 }}>
            Orders people have paid for, and the BSTY each one is owed. You send it from the treasury's own wallet; this page never holds a key and sends nothing. How the desk works, what it puts at risk and how to set it up is in <a href="https://github.com/NetworksManager/ordpool-globalboost/blob/main/docs/SWAP.md" target="_blank" rel="noopener">docs/SWAP.md</a>.
          </p>
        </div>
        {token && <div className="nav-arrows"><button className="btn sm" onClick={load}>Refresh</button><button className="btn sm" onClick={close}>Close the desk</button></div>}
      </div>

      {loaded && !on && <Card><p className="muted" style={{ margin: 0 }}>The treasury desk is not switched on here. It opens when TREASURY_ENABLED and the other TREASURY_ settings are in the server's .env; the API's log says which one is missing.</p></Card>}

      {on && !token && (
        <Card title="Open the desk">
          <p className="small muted" style={{ marginTop: 0 }}>Type the desk token: the value of TREASURY_ADMIN_TOKEN on the server. It is kept for this browser tab only and is gone when the tab closes.</p>
          <form className="row" onSubmit={(e) => { e.preventDefault(); open(); }}>
            <input className="input mono" style={{ flex: 1, minWidth: 220 }} type="password" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Desk token" aria-label="Desk token" />
            <button className="btn primary" type="submit" disabled={!typed.trim()}>Open</button>
          </form>
          {error && <div style={{ marginTop: 10 }}><ErrorBox error={error} /></div>}
        </Card>
      )}

      {on && token && (
        !list ? (error ? <ErrorBox error={error} /> : <Loading lines={4} />) : (
          <>
            <div className="grid grid-2">
              <Card title="To send now">
                <div className="desk-total">{coins(list.due.boosts)} <span className="muted">BSTY</span></div>
                <div className="small muted">{list.due.orders === 0 ? 'Nothing is waiting.' : `${list.due.orders} order${list.due.orders === 1 ? '' : 's'} paid for and waiting. Promise to buyers: within ${list.desk.hours} hours.`}</div>
              </Card>
              <Card title="Where payments arrive">
                <div className="small muted">SimpleSwap delivers every payment as {coinName(list.desk.intake)} to this address. Check that it is yours before you switch the desk on, and look at that wallet before you pay an order.</div>
                <div className="mono small break" style={{ marginTop: 6 }}>{list.desk.address} <Copy text={list.desk.address} /></div>
                <div className="small" style={{ marginTop: 6 }}>Desk price: <b>1 {coinName(list.desk.intake)} = {list.desk.rate} BSTY</b> (TREASURY_RATE)</div>
              </Card>
            </div>
            {error && <ErrorBox error={error} />}
            <Card title="Orders">
              {list.orders.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No orders yet.</p> : (
                <div className="exchange-list">{list.orders.map((o) => <OrderRow key={o.id} o={o} token={token} onChange={load} />)}</div>
              )}
              <p className="small dim" style={{ marginBottom: 0 }}>
                Orders nobody paid for are forgotten after sixty days. Paid ones stay: they are the desk's books. Before paying a large order, check the arrival in the treasury's own wallet, not only here.
              </p>
            </Card>
          </>
        )
      )}
    </>
  );
}
