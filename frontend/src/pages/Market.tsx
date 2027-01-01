/**
 * Marketplace: browse listings, buy one, list an inscription for sale.
 * The explorer only stores signed offers and prepares transactions; keys stay
 * in the user's wallet. See docs/MARKETPLACE.md.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AddressLink, Amount, Badge, Card, Copy, ErrorBox, Hash, KV, Loading, Pager } from '../components/ui';
import { InscriptionMedia } from '../components/Inscription';
import { api, apiPost, type InscriptionCard, type Listing, type ListingDetail, type Paged, type PurchaseDraft, type RecommendedFees, type SellDraft } from '../lib/api';
import { useApi, useTitle } from '../lib/hooks';
import { useLive } from '../lib/live';
import { bsty, COIN, num } from '../lib/format';
import { ECO, ordInscriptionUrl } from '../lib/links';
import { useBurner } from '../lib/site';
import { BurnerLink, BurnerStrip } from '../components/Burner';
import { linkOrNull } from '../lib/burner';
import { GetBstyCard } from '../components/BstyMarket';

const KINDS: [string, string][] = [['', 'Everything'], ['image', 'Images'], ['video', 'Video'], ['audio', 'Audio'], ['html', 'HTML'], ['text', 'Text'], ['json', 'JSON'], ['svg', 'SVG'], ['model', '3D'], ['pdf', 'PDF'], ['other', 'Other']];
const SORTS: [string, string][] = [['newest', 'Newest'], ['price_asc', 'Lowest price'], ['price_desc', 'Highest price'], ['number', 'Inscription number']];
const TOKENS_KEY = 'ordpool.market.manage';

/** Manage codes of listings made in this browser. */
function savedTokens(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(TOKENS_KEY) ?? '{}') as Record<string, string>; } catch { return {}; }
}
function saveToken(id: number, token: string) {
  try { localStorage.setItem(TOKENS_KEY, JSON.stringify({ ...savedTokens(), [id]: token })); } catch { /* private mode: the code is shown on the page */ }
}

/** "1.5" BSTY as boosts, or null when it is not an amount. */
export function parseBsty(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,8})?$/.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  const boosts = Number(whole) * COIN + Number(frac.padEnd(8, '0'));
  return Number.isSafeInteger(boosts) ? boosts : null;
}

const STATUS_TONE: Record<string, '' | 'green' | 'amber' | 'navy'> = { active: 'green', sold: 'navy', moved: '', delisted: '' };
const STATUS_TEXT: Record<string, string> = { active: 'For sale', sold: 'Sold', moved: 'Moved by its owner', delisted: 'Delisted' };

function ListingCard({ l }: { l: Listing }) {
  const ins = l.inscription;
  return (
    <Link to={`/market/listing/${l.id}`} className="ins-card market-card">
      <div className="ins-media">{ins && <InscriptionMedia id={ins.id} kind={ins.kind} />}</div>
      <div className="ins-meta">
        <span className="num">#{ins ? ins.number.toLocaleString() : '?'}</span>
        <span className="dim tiny">{ins?.contentType?.split(';')[0] ?? ''}</span>
      </div>
      {ins && (ins.title || ins.metaprotocol) && <div className="ins-title">{ins.title ?? ins.metaprotocol}</div>}
      <div className="market-price">
        <strong>{bsty(l.price)} BSTY</strong>
        {l.pending && <Badge tone="amber">being bought</Badge>}
      </div>
    </Link>
  );
}

export function MarketPage() {
  useTitle('Market');
  const [params, setParams] = useSearchParams();
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === '') next.delete(k); else next.set(k, v); }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };
  const page = Number(params.get('page') ?? 0) || 0;
  const { blockTick } = useLive();
  const query = useMemo(() => {
    const p = new URLSearchParams();
    for (const k of ['kind', 'collection', 'q', 'seller', 'sort', 'status']) { const v = params.get(k); if (v) p.set(k, v); }
    const min = parseBsty(params.get('min') ?? '');
    const max = parseBsty(params.get('max') ?? '');
    if (min !== null) p.set('minPrice', String(min));
    if (max !== null) p.set('maxPrice', String(max));
    p.set('page', String(page));
    p.set('limit', '24');
    return p.toString();
  }, [params, page]);
  const list = useApi<Paged<Listing> & { floor: number | null }>(`/market/listings?${query}`, [blockTick]);
  const sold = params.get('status') === 'sold';
  const burner = useBurner();

  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">Marketplace</span>
          <h1>GlobalBoost Ordinals for sale</h1>
          <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
            Sellers sign an offer in their own wallet and buyers pay them directly, in one transaction. The explorer checks every offer against the chain and never holds keys or coins.{' '}
            <Link to="/market/sell">Sell an inscription</Link>
          </p>
        </div>
        <div className="nav-arrows"><Link className="btn primary" to="/market/sell">Sell</Link></div>
      </div>
      <BurnerStrip
        title="Buy and sell in a few taps with the burner wallet"
        actions={<><BurnerLink to={burner.market} className="btn primary">Open this market in Burner</BurnerLink><BurnerLink to={burner.ordinals} className="btn">Sell from Burner</BurnerLink></>}
      >
        GlobalBoost Burner speaks this market's protocol: it signs the same offers and completes the same purchases, with no console and nothing to paste. Every listing's page has a <b>Buy in Burner</b> button. The <a href={ECO.wallet} target="_blank" rel="noopener">GlobalBoost Wallet ↗</a> on the desktop buys and sells here too.
      </BurnerStrip>
      <Card>
        <div className="market-filters">
          <label className="field"><span className="label">Kind</span>
            <select className="input" value={params.get('kind') ?? ''} onChange={(e) => set({ kind: e.target.value })}>{KINDS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          <label className="field"><span className="label">Sort</span>
            <select className="input" value={params.get('sort') ?? 'newest'} onChange={(e) => set({ sort: e.target.value })}>{SORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          <label className="field"><span className="label">Title or collection name</span>
            <input className="input" defaultValue={params.get('q') ?? ''} placeholder="Search" onKeyDown={(e) => { if (e.key === 'Enter') set({ q: (e.target as HTMLInputElement).value.trim() }); }} onBlur={(e) => set({ q: e.target.value.trim() })} />
          </label>
          <label className="field"><span className="label">Collection (parent inscription)</span>
            <input className="input mono" defaultValue={params.get('collection') ?? ''} placeholder="txid…i0" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') set({ collection: (e.target as HTMLInputElement).value.trim() }); }} onBlur={(e) => set({ collection: e.target.value.trim() })} />
          </label>
          <label className="field"><span className="label">Price from (BSTY)</span>
            <input className="input" inputMode="decimal" defaultValue={params.get('min') ?? ''} onBlur={(e) => set({ min: e.target.value.trim() })} />
          </label>
          <label className="field"><span className="label">Price to (BSTY)</span>
            <input className="input" inputMode="decimal" defaultValue={params.get('max') ?? ''} onBlur={(e) => set({ max: e.target.value.trim() })} />
          </label>
        </div>
        <div className="tabs" role="tablist" style={{ marginTop: 14 }}>
          <button role="tab" aria-selected={!sold} className={!sold ? 'active' : ''} onClick={() => set({ status: null })}>For sale {!sold && list.data && <span className="count">{num(list.data.total)}</span>}</button>
          <button role="tab" aria-selected={sold} className={sold ? 'active' : ''} onClick={() => set({ status: 'sold' })}>Sold {sold && list.data && <span className="count">{num(list.data.total)}</span>}</button>
          <span className="spacer" />
          {list.data?.floor != null && !sold && <span className="small muted" style={{ alignSelf: 'center' }}>Lowest: <strong>{bsty(list.data.floor)} BSTY</strong></span>}
        </div>
        {list.error ? <ErrorBox error={list.error} /> : !list.data ? <Loading lines={6} /> : list.data.items.length === 0 ? (
          <div className="center-msg">{sold ? 'Nothing has sold here yet.' : 'Nothing is for sale with these filters.'} <Link to="/market/sell">List the first one</Link>.</div>
        ) : (
          <>
            <div className="ins-grid">{list.data.items.map((l) => <ListingCard key={l.id} l={l} />)}</div>
            <Pager page={page} hasNext={(page + 1) * 24 < list.data.total} onPage={(p) => set({ page: p ? String(p) : null })} total={list.data.total} perPage={24} />
          </>
        )}
      </Card>
      <GetBstyCard title="Need BSTY to buy?" blurb="Prices here are in BSTY. Three ways to get some, from no trust needed to an exchange account." />
    </>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="market-steps">{children}</ol>;
}

function Command({ text }: { text: string }) {
  return (
    <div className="market-command">
      <pre>{text}</pre>
      <Copy text={text} />
    </div>
  );
}

function BuyPanel({ listing }: { listing: ListingDetail }) {
  const fees = useApi<RecommendedFees>('/fees/recommended');
  const [payFrom, setPayFrom] = useState('');
  const [receive, setReceive] = useState('');
  const [feeRate, setFeeRate] = useState('');
  const [draft, setDraft] = useState<PurchaseDraft | null>(null);
  const [signed, setSigned] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txid, setTxid] = useState<string | null>(null);
  const rate = Number(feeRate || fees.data?.halfHourFee || 1);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const prepare = () => run(async () => {
    setDraft(null);
    setDraft(await apiPost<PurchaseDraft>(`/market/listings/${listing.id}/buy`, { payFrom: payFrom.trim(), receive: (receive || payFrom).trim(), feeRate: rate }));
  });
  const send = () => run(async () => setTxid((await apiPost<{ txid: string }>('/market/broadcast', { signed })).txid));

  if (txid) {
    return (
      <div className="notice">
        <strong>Sent.</strong> The inscription is yours once this transaction confirms: <Hash value={txid} to={`/tx/${txid}`} shorten={10} />
      </div>
    );
  }
  return (
    <>
      <Steps>
        <li>
          <strong>Your addresses.</strong> Pay from a gb1… address of your wallet that holds at least three separate coins. Receive on a Taproot (gb1p…) address.
          <div className="market-form">
            <label className="field"><span className="label">Pay from</span><input className="input mono" value={payFrom} onChange={(e) => setPayFrom(e.target.value)} placeholder="gb1…" spellCheck={false} /></label>
            <label className="field"><span className="label">Send the inscription to</span><input className="input mono" value={receive} onChange={(e) => setReceive(e.target.value)} placeholder="gb1p… (default: the paying address)" spellCheck={false} /></label>
            <label className="field"><span className="label">Fee rate (boost/vB)</span><input className="input" inputMode="numeric" value={feeRate} onChange={(e) => setFeeRate(e.target.value)} placeholder={String(fees.data?.halfHourFee ?? 1)} /></label>
          </div>
          <button className="btn primary sm" disabled={busy || !payFrom.trim()} onClick={() => void prepare()}>{busy && !draft ? 'Preparing…' : 'Prepare the purchase'}</button>
        </li>
        {draft && (
          <>
            <li>
              <strong>Check it.</strong>
              <KV rows={[
                ['Price, to the seller', <Amount key="p" boosts={draft.price} />],
                ['Network fee', <span key="f"><Amount boosts={draft.fee} /> <span className="dim small">({draft.vsize} vB at {draft.feeRate} boost/vB)</span></span>],
                ['You pay in total', <strong key="c"><Amount boosts={draft.cost} /></strong>],
                ['Inscription goes to', <AddressLink key="a" address={draft.outputs.inscription.address} shorten={12} />],
                ['Comes straight back to you', <Amount key="r" boosts={draft.outputs.padReturn.value + (draft.outputs.change?.value ?? 0)} />],
              ]} />
            </li>
            <li>
              <strong>Sign it in your wallet.</strong> In the GlobalBoost Wallet console (or <code>globalboost-cli</code>) run this, then copy the <code>psbt</code> (or <code>hex</code>) it prints. Your wallet shows the same amounts before it signs.
              <Command text={`walletprocesspsbt "${draft.psbt}"`} />
            </li>
            <li>
              <strong>Paste the signed result and send.</strong>
              <textarea className="input mono" rows={4} value={signed} onChange={(e) => setSigned(e.target.value)} placeholder="Signed PSBT or raw transaction" spellCheck={false} />
              <button className="btn primary sm" style={{ marginTop: 8 }} disabled={busy || !signed.trim()} onClick={() => void send()}>{busy ? 'Sending…' : 'Broadcast'}</button>
            </li>
          </>
        )}
      </Steps>
      {error && <div className="notice error" style={{ marginTop: 10 }}>{error}</div>}
    </>
  );
}

type BuyWith = 'burner' | 'wallet' | 'console';

/** Buying a listing: with the burner (fewest steps), the desktop wallet, or a console. */
function BuyWays({ listing }: { listing: ListingDetail }) {
  const burner = useBurner();
  const [way, setWay] = useState<BuyWith>('burner');
  const buyLink = linkOrNull(() => burner.listing(listing.id));
  return (
    <>
      <div className="tabs" role="tablist" style={{ marginBottom: 12 }}>
        <button role="tab" aria-selected={way === 'burner'} className={way === 'burner' ? 'active' : ''} onClick={() => setWay('burner')}>Burner wallet</button>
        <button role="tab" aria-selected={way === 'wallet'} className={way === 'wallet' ? 'active' : ''} onClick={() => setWay('wallet')}>GlobalBoost Wallet</button>
        <button role="tab" aria-selected={way === 'console'} className={way === 'console' ? 'active' : ''} onClick={() => setWay('console')}>Console (PSBT)</button>
      </div>
      {way === 'burner' && (
        <div>
          {buyLink && <BurnerLink to={buyLink} className="btn primary">Buy in Burner for {bsty(listing.price)} BSTY</BurnerLink>}
          <ol className="small steps" style={{ marginTop: 12 }}>
            <li>The burner opens on this listing. It asks once per visit before it looks at the market.</li>
            <li>Press <b>Buy</b>, then <b>Review</b>. The burner checks every line of the purchase against the signed offer, and builds it again from the checked numbers.</li>
            <li>Hold to sign and send. The inscription is yours with the next block.</li>
          </ol>
          <p className="small muted">A purchase needs three separate coins at one address. A burner that was filled once has one: it then offers <b>Make small coins</b>, which costs a network fee and one block.</p>
          <p className="small dim" style={{ marginBottom: 0 }}>
            No burner yet? <BurnerLink to={burner.home} className="">Create one</BurnerLink>, then <Link to="/swap">get BSTY</Link>. The listing number is this explorer's, so the burner has to point at this explorer (it does unless you changed its settings).
          </p>
        </div>
      )}
      {way === 'wallet' && (
        <div>
          <ol className="small steps">
            <li>Open the GlobalBoost Wallet and go to <b>Ordinals</b>, then the market.</li>
            <li>Find listing <b>{listing.id}</b>{listing.inscription ? <> (inscription #{listing.inscription.number.toLocaleString()})</> : null} and buy it there. The wallet signs with your own node; there is nothing to paste.</li>
          </ol>
          <div className="row">
            <a className="btn sm" href={ECO.wallet} target="_blank" rel="noopener">Get the wallet ↗</a>
            <a className="btn sm" href={ECO.walletDownloads} target="_blank" rel="noopener">Downloads ↗</a>
          </div>
          <p className="small dim" style={{ marginBottom: 0 }}>The wallet runs its own node, checks every block itself and can connect over Tor.</p>
        </div>
      )}
      {way === 'console' && <BuyPanel listing={listing} />}
    </>
  );
}

export function ListingPage() {
  const { id } = useParams();
  const { blockTick } = useLive();
  const [reload, setReload] = useState(0);
  const { data: l, error } = useApi<ListingDetail>(`/market/listings/${id}`, [blockTick, reload]);
  useTitle(l?.inscription ? `Inscription #${l.inscription.number} for sale` : 'Listing');
  const [token, setToken] = useState('');
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (id) setToken(savedTokens()[id] ?? ''); }, [id]);

  if (error) return <ErrorBox error={error} />;
  if (!l) return <Card><Loading lines={8} /></Card>;
  const ins = l.inscription;
  const delist = async () => {
    try {
      await apiPost(`/market/listings/${l.id}/delist`, { token: token.trim() });
      setNote('Delisted here. The signed offer itself stays valid until you move the inscription to another output.');
      setReload((n) => n + 1);
    } catch (err) { setNote((err as Error).message); }
  };

  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow"><Link to="/market">Marketplace</Link> › Listing {l.id}</span>
          <h1>{ins ? <>Inscription #{ins.number.toLocaleString()}</> : 'Listing'} <Badge tone={STATUS_TONE[l.status] ?? ''}>{STATUS_TEXT[l.status] ?? l.status}</Badge></h1>
        </div>
      </div>
      <div className="market-layout">
        <Card>
          {ins && <div className="market-media"><InscriptionMedia id={ins.id} kind={ins.kind} mode="full" title={ins.title ?? undefined} /></div>}
          <KV rows={[
            ['Price', <strong key="p" style={{ fontSize: 18 }}><Amount boosts={l.price} /></strong>],
            ['Inscription', ins ? <Link key="i" to={`/inscription/${ins.id}`}>#{ins.number.toLocaleString()} {ins.title ?? ''}</Link> : '?'],
            ['Seller', <AddressLink key="s" address={l.seller} shorten={12} />],
            ['Paid to', <AddressLink key="t" address={l.payout} shorten={12} />],
            ['Travels with it', <span key="v"><Amount boosts={l.postage} /> <span className="dim small">on the same output</span></span>],
            ['Output', <Hash key="o" value={`${l.outpoint.txid}:${l.outpoint.vout}`} to={`/tx/${l.outpoint.txid}`} shorten={10} />],
            ...(l.closed ? [[l.status === 'sold' ? 'Sold in' : 'Moved in', <Hash key="c" value={l.closed.txid} to={`/tx/${l.closed.txid}`} shorten={10} />] as [ReactNode, ReactNode]] : []),
          ]} />
          {l.onOutput.length > 1 && (
            <div className="notice" style={{ marginTop: 12 }}>
              This output holds {l.onOutput.length} inscriptions and they are sold together: {l.onOutput.map((o: InscriptionCard) => <Link key={o.id} to={`/inscription/${o.id}`} style={{ marginRight: 8 }}>#{o.number.toLocaleString()}</Link>)}
            </div>
          )}
        </Card>
        <div style={{ display: 'grid', gap: 16, alignContent: 'start', minWidth: 0 }}>
          <Card title="Checks">
            {l.status === 'active' ? (
              <ul className="market-checks">
                <li className={l.verified ? 'ok' : 'bad'}>{l.verified ? 'The inscription is on the offered output, and the offer is signed by the key that owns it.' : 'The offer could not be verified against the chain. Do not buy.'}</li>
                <li className={l.pending ? 'warn' : 'ok'}>{l.pending ? 'A transaction spending this output is in the mempool: someone is buying or moving it.' : 'Nothing is spending this output right now.'}</li>
                <li>Second opinion: {ins && <a href={ordInscriptionUrl(ins.id)} target="_blank" rel="noreferrer">look this inscription up on the ord explorer ↗</a>}</li>
              </ul>
            ) : <p className="muted" style={{ margin: 0 }}>This listing is closed: {(STATUS_TEXT[l.status] ?? l.status).toLowerCase()}.</p>}
          </Card>
          {l.status === 'active' && l.verified && !l.pending && <Card title="Buy" more={<Link to="/swap">Need BSTY? ›</Link>}><BuyWays listing={l} /></Card>}
          {l.status === 'active' && (
            <Card title="Your listing?">
              <p className="small muted" style={{ marginTop: 0 }}>Delisting hides the offer here. To cancel it for good, send the inscription to a new address of yours: that makes the signed offer worthless.</p>
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input className="input mono" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Manage code" spellCheck={false} />
                <button className="btn sm" disabled={!token.trim()} onClick={() => void delist()}>Delist</button>
              </div>
              {note && <p className="small" style={{ marginBottom: 0 }}>{note}</p>}
            </Card>
          )}
          {note && l.status !== 'active' && <div className="notice">{note}</div>}
        </div>
      </div>
    </>
  );
}

export function SellPage() {
  useTitle('Sell an inscription');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const burner = useBurner();
  const [inscription, setInscription] = useState(params.get('inscription') ?? '');
  const [price, setPrice] = useState('');
  const [payout, setPayout] = useState('');
  const [draft, setDraft] = useState<SellDraft | null>(null);
  const [signed, setSigned] = useState('');
  const [done, setDone] = useState<{ id: number; manageToken: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boosts = parseBsty(price);
  // With a full inscription id typed, the button goes straight to that inscription in the burner.
  const sellLink = linkOrNull(() => burner.inscription(inscription));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const prepare = () => run(async () => {
    setDraft(null);
    const q = new URLSearchParams({ inscription: inscription.trim(), price: String(boosts), payout: payout.trim() });
    setDraft(await api<SellDraft>(`/market/sell/prepare?${q}`));
  });
  const submit = () => run(async () => {
    const r = await apiPost<{ id: number; manageToken: string }>('/market/listings', { inscription: draft!.inscription.id, psbt: signed });
    saveToken(r.id, r.manageToken);
    setDone(r);
  });

  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow"><Link to="/market">Marketplace</Link> › Sell</span>
          <h1>Sell an inscription</h1>
          <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>You sign an offer in your own wallet. It says: this inscription may be taken by any transaction that pays me this price. Nothing moves until a buyer pays, and you can withdraw by moving the inscription.</p>
        </div>
      </div>
      {!done && (
        <BurnerStrip
          title="The shortest way: sell from the wallet that holds it"
          actions={sellLink
            ? <BurnerLink to={sellLink} className="btn primary">Sell this one in Burner</BurnerLink>
            : <BurnerLink to={burner.ordinals} className="btn primary">Choose one in Burner</BurnerLink>}
        >
          In GlobalBoost Burner: open the inscription, tap <b>Sell</b>, type a price, and hold. The burner signs the same offer this page prepares and lists it here, and it remembers the manage code for you. Something you just created can be priced before its first block. The <a href={ECO.wallet} target="_blank" rel="noopener">GlobalBoost Wallet ↗</a> sells from its Ordinals screen in the same way. The steps below are for a wallet console.
        </BurnerStrip>
      )}
      <Card title={done ? undefined : 'With a wallet console'}>
        {done ? (
          <>
            <div className="notice"><strong>Listed.</strong> <Link to={`/market/listing/${done.id}`}>See your listing</Link></div>
            <p>Keep this manage code. It lets you delist from another browser:</p>
            <Command text={done.manageToken} />
            <p className="small muted">Delisting only hides the offer on this site. To cancel an offer for good, or before you ask a higher price, send the inscription to a new address of yours.</p>
            <button className="btn" onClick={() => navigate('/market')}>Back to the market</button>
          </>
        ) : (
          <Steps>
            <li>
              <strong>What and for how much.</strong>
              <div className="market-form">
                <label className="field"><span className="label">Inscription (id or number)</span><input className="input mono" value={inscription} onChange={(e) => setInscription(e.target.value)} placeholder="txid…i0" spellCheck={false} /></label>
                <label className="field"><span className="label">Price (BSTY)</span><input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="25" /></label>
                <label className="field"><span className="label">Pay me at</span><input className="input mono" value={payout} onChange={(e) => setPayout(e.target.value)} placeholder="gb1…" spellCheck={false} /></label>
              </div>
              {price && boosts === null && <p className="small" style={{ color: '#ffb3bc' }}>Enter the price in BSTY, for example 25 or 0.5.</p>}
              <button className="btn primary sm" disabled={busy || !inscription.trim() || !payout.trim() || boosts === null} onClick={() => void prepare()}>{busy && !draft ? 'Preparing…' : 'Prepare the offer'}</button>
            </li>
            {draft && (
              <>
                <li>
                  <strong>Check it.</strong>
                  <KV rows={[
                    ['Inscription', <Link key="i" to={`/inscription/${draft.inscription.id}`}>#{draft.inscription.number.toLocaleString()}</Link>],
                    ['Owned by', <AddressLink key="o" address={draft.owner} shorten={12} />],
                    ['You receive', <strong key="p"><Amount boosts={draft.price} /></strong>],
                    ['At', <AddressLink key="a" address={draft.payout} shorten={12} />],
                    ['Goes to the buyer with it', <span key="v"><Amount boosts={draft.postage} /> <span className="dim small">the boosts on the same output</span></span>],
                  ]} />
                  {draft.inscriptionsOnOutput > 1 && <div className="notice warn" style={{ marginTop: 10 }}>This output holds {draft.inscriptionsOnOutput} inscriptions. All of them are sold together. Move this one to its own output first if that is not what you want.</div>}
                </li>
                <li>
                  <strong>Sign it in the wallet that owns the inscription.</strong> In the GlobalBoost Wallet console (or <code>globalboost-cli</code>) run this and copy the <code>psbt</code> it prints. The signature type matters: it is what lets a buyer add the payment.
                  <Command text={`walletprocesspsbt "${draft.psbt}" true "SINGLE|ANYONECANPAY"`} />
                </li>
                <li>
                  <strong>Paste the signed offer.</strong>
                  <textarea className="input mono" rows={4} value={signed} onChange={(e) => setSigned(e.target.value)} placeholder="Signed PSBT" spellCheck={false} />
                  <button className="btn primary sm" style={{ marginTop: 8 }} disabled={busy || !signed.trim()} onClick={() => void submit()}>{busy ? 'Checking…' : 'List it'}</button>
                </li>
              </>
            )}
          </Steps>
        )}
        {error && <div className="notice error" style={{ marginTop: 10 }}>{error}</div>}
      </Card>
    </>
  );
}

/** On an inscription page: its listing, or a way to sell it. */
export function MarketLine({ id }: { id: string }) {
  const { blockTick } = useLive();
  const { data } = useApi<{ active: Listing | null }>(`/market/inscription/${id}`, [blockTick]);
  if (!data) return null;
  return data.active ? (
    <Link className="btn sm primary" to={`/market/listing/${data.active.id}`}>For sale: {bsty(data.active.price)} BSTY</Link>
  ) : (
    <Link className="btn sm" to={`/market/sell?inscription=${id}`}>Sell</Link>
  );
}
