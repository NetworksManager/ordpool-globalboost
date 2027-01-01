import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ImageResizer, VideoPrep } from '../components/MediaPrep';
import { DEFAULT_OPTIONS, isImageType, resizeImage, supportedFormats } from '../lib/imageResize';
import { BurnerLink } from '../components/Burner';
import { useBurner } from '../lib/site';
import { linkOrNull } from '../lib/burner';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, Copy, ErrorBox, Badge, Boosts, Amount } from '../components/ui';
import { useApi, useTitle } from '../lib/hooks';
import { api, API_BASE, contentUrl, type RecommendedFees } from '../lib/api';
import { bytes } from '../lib/format';
import {
  DEFAULT_POSTAGE, MAX_BODY, METADATA_PUSH, MIN_FEE_RATE, MIN_POSTAGE, NETWORKS,
  buildReveal, buildSweep, createSession, estimate, eventsToHtml, isTaproot, loadRecoveryFile, longDate,
  metadataBytes, recoveryFile, todayIso, utf8, validateAddress, validateId,
  type Built, type ChainName, type InscriptionInput, type Session, type Utxo,
} from '../lib/inscribe';

type ContentMode = 'text' | 'html' | 'json' | 'file' | 'delegate';
type MetaMode = 'none' | 'quick' | 'events' | 'fields' | 'collection' | 'json';
/** Simple ('quick'): a photo or a few words, made small and inscribed with one button. Advanced ('full'): every field an inscription can have. */
type Mode = 'quick' | 'full';
type Picked = { name: string; type: string; bytes: Uint8Array; url: string };

interface EventRow { title: string; category: string; location: string; summary: string }
interface Trait { trait: string; value: string }

const CONTENT_TYPES: Record<Exclude<ContentMode, 'file' | 'delegate'>, string> = {
  text: 'text/plain;charset=utf-8',
  html: 'text/html;charset=utf-8',
  json: 'application/json',
};

const emptyEvent = (): EventRow => ({ title: '', category: '', location: '', summary: '' });
const newsMetaprotocol = (date: string) => `Today's Events – ${longDate(date)} | GlobalBoost Ordinal`;

function guessType(name: string, type: string): string {
  if (type) return type;
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
    txt: 'text/plain;charset=utf-8', md: 'text/markdown;charset=utf-8', html: 'text/html;charset=utf-8', htm: 'text/html;charset=utf-8',
    json: 'application/json', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf', glb: 'model/gltf-binary',
  };
  return map[ext] ?? 'application/octet-stream';
}

function download(name: string, data: string | Uint8Array, type: string) {
  const blob = new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** A labelled form control: the label names it, the hint or error describes it. */
function Field({ label, hint, error, children, wide }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }>; wide?: boolean }) {
  const id = useId();
  const note = error || hint;
  const control = isValidElement(children) && typeof children.type === 'string'
    ? cloneElement(children, { id, 'aria-describedby': note ? `${id}-note` : undefined, 'aria-invalid': error ? true : undefined })
    : children;
  return (
    <div className={`field ${wide ? 'wide' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {control}
      {error ? <span id={`${id}-note`} className="field-error">{error}</span> : hint ? <span id={`${id}-note`} className="field-hint">{hint}</span> : null}
    </div>
  );
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, l]) => <button type="button" key={v} className={value === v ? 'active' : ''} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

export function InscribePage() {
  useTitle('Inscribe');
  const [params] = useSearchParams();
  const status = useApi<{ chain: ChainName | null }>('/status');
  const fees = useApi<RecommendedFees>('/fees/recommended');
  const chain = status.data?.chain ?? null;
  const net = chain ? NETWORKS[chain] ?? null : null;

  // A link with a template or an inscription to copy opens every field. Otherwise the short form comes first.
  const [mode, setMode] = useState<Mode>(params.get('template') || params.get('from') || ['full', 'advanced'].includes(params.get('mode') ?? '') ? 'full' : 'quick');
  const [qTitle, setQTitle] = useState('');
  const [qDesc, setQDesc] = useState('');

  // ---- Content ----
  const [contentMode, setContentMode] = useState<ContentMode>('text');
  const [text, setText] = useState('');
  const [file, setFile] = useState<Picked | null>(null);
  const [contentType, setContentType] = useState(CONTENT_TYPES.text);
  const [autoHtml, setAutoHtml] = useState(false);

  // ---- Metadata ----
  const [metaMode, setMetaMode] = useState<MetaMode>(mode === 'quick' ? 'quick' : 'none');
  const [evTitle, setEvTitle] = useState("Today's Major Events");
  const [evDate, setEvDate] = useState(todayIso());
  const [evTz, setEvTz] = useState('UTC');
  const [evNotes, setEvNotes] = useState('');
  const [events, setEvents] = useState<EventRow[]>([emptyEvent()]);
  const [fTitle, setFTitle] = useState('');
  const [fDate, setFDate] = useState('');
  const [fCategory, setFCategory] = useState('');
  const [fLocation, setFLocation] = useState('');
  const [fSummary, setFSummary] = useState('');
  const [fNotes, setFNotes] = useState('');
  const [fTags, setFTags] = useState('');
  const [cName, setCName] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cCollection, setCCollection] = useState('');
  const [traits, setTraits] = useState<Trait[]>([{ trait: '', value: '' }]);
  const [jsonText, setJsonText] = useState('{\n  \n}');

  // ---- Envelope and outputs ----
  const [metaprotocol, setMetaprotocol] = useState('');
  const [mpAuto, setMpAuto] = useState(false);
  const [delegate, setDelegate] = useState('');
  const [parent, setParent] = useState('');
  const [destination, setDestination] = useState('');
  const [change, setChange] = useState('');
  const [postage, setPostage] = useState(String(DEFAULT_POSTAGE));
  const [feeRate, setFeeRate] = useState('');
  const [finish, setFinish] = useState<'wallet' | 'direct' | 'burner'>(mode === 'quick' ? 'direct' : 'wallet');
  const [prefillNote, setPrefillNote] = useState<string | null>(null);

  // ---- Templates: ?template=news, ?from=<inscription id> ----
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current) return;
    const template = params.get('template');
    const from = params.get('from');
    if (template === 'news') {
      prefilled.current = true;
      setMode('full');
      setFinish('wallet');
      setMetaMode('events');
      setContentMode('html');
      setContentType(CONTENT_TYPES.html);
      setAutoHtml(true);
      setMpAuto(true);
    } else if (from) {
      prefilled.current = true;
      setMode('full');
      setFinish('wallet');
      setMetaMode('none');
      void (async () => {
        try {
          const d = await api<{ id: string; number: number; contentType: string | null; kind: string; contentLength: number; metaprotocol: string | null; metadata: unknown; isNews?: boolean; delegate: string | null }>(`/inscription/${encodeURIComponent(from)}`);
          const m = (d.metadata && typeof d.metadata === 'object' && !Array.isArray(d.metadata)) ? d.metadata as Record<string, unknown> : null;
          const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
          if (m && Array.isArray(m.events)) {
            setMetaMode('events');
            setEvTitle(str(m.title) || "Today's Major Events");
            setEvDate(d.isNews ? todayIso() : str(m.date) || todayIso());
            setEvTz(str(m.timezone) || 'UTC');
            setEvNotes(str(m.notes));
            setEvents((m.events as unknown[]).filter((e) => e && typeof e === 'object').map((e) => {
              const o = e as Record<string, unknown>;
              return { title: str(o.title), category: str(o.category), location: str(o.location), summary: str(o.summary) };
            }));
          } else if (m && Array.isArray(m.attributes)) {
            setMetaMode('collection');
            setCName(str(m.name));
            setCDesc(str(m.description));
            setCCollection(m.collection && typeof m.collection === 'object' ? str((m.collection as Record<string, unknown>).name) : str(m.collection));
            setTraits((m.attributes as unknown[]).map((a) => ({ trait: str((a as Record<string, unknown>)?.trait_type), value: str((a as Record<string, unknown>)?.value) })));
          } else if (m) {
            setMetaMode('json');
            setJsonText(JSON.stringify(m, null, 2));
          }
          if (d.isNews && d.metaprotocol && /today'?s events/i.test(d.metaprotocol)) setMpAuto(true);
          else if (d.metaprotocol) setMetaprotocol(d.metaprotocol);
          if (d.isNews) {
            setContentMode('html');
            setContentType(CONTENT_TYPES.html);
            setAutoHtml(true);
          } else if (d.contentType && /^(text\/|application\/json)/i.test(d.contentType) && d.contentLength <= 200_000) {
            const body = await fetch(contentUrl(d.id)).then((r) => r.text());
            setContentMode(/html/i.test(d.contentType) ? 'html' : /json/i.test(d.contentType) ? 'json' : 'text');
            setContentType(d.contentType);
            setText(body);
          } else if (d.contentType) {
            setContentMode('delegate');
            setDelegate(d.delegate ?? d.id);
          }
          setPrefillNote(`Fields copied from inscription #${d.number.toLocaleString()}. Change what you need; nothing is sent until you choose how to inscribe.`);
        } catch (e) {
          setPrefillNote(`Could not copy that inscription: ${(e as Error).message}`);
        }
      })();
    }
  }, [params]);

  useEffect(() => {
    if (!feeRate && fees.data) setFeeRate(String(Math.max(MIN_FEE_RATE, Math.ceil(fees.data.halfHourFee || fees.data.minimumFee || MIN_FEE_RATE))));
  }, [fees.data, feeRate]);

  // ---- Metadata object ----
  const metadata = useMemo((): { value: unknown | null; error: string | null } => {
    const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && !(Array.isArray(v) && v.length === 0)));
    switch (metaMode) {
      case 'none': return { value: null, error: null };
      case 'quick': {
        // The two names Ordpool and the wallets' galleries look for.
        const v = clean({ title: qTitle.trim(), description: qDesc.trim() });
        return { value: Object.keys(v).length ? v : null, error: null };
      }
      case 'events': return {
        value: clean({
          date: evDate, events: events.filter((e) => e.title || e.summary || e.category || e.location).map((e) => clean({ category: e.category.trim(), location: e.location.trim(), summary: e.summary.trim(), title: e.title.trim() })),
          notes: evNotes.trim(), timezone: evTz.trim(), title: evTitle.trim(),
        }),
        error: null,
      };
      case 'fields': return {
        value: clean({ title: fTitle.trim(), date: fDate, category: fCategory.trim(), location: fLocation.trim(), summary: fSummary.trim(), notes: fNotes.trim(), tags: fTags.split(',').map((t) => t.trim()).filter(Boolean) }),
        error: null,
      };
      case 'collection': return {
        value: clean({
          name: cName.trim(), description: cDesc.trim(), collection: cCollection.trim() ? { name: cCollection.trim() } : '',
          attributes: traits.filter((t) => t.trait.trim() && t.value.trim()).map((t) => ({ trait_type: t.trait.trim(), value: t.value.trim() })),
        }),
        error: null,
      };
      case 'json':
        try {
          const v = JSON.parse(jsonText);
          return { value: v, error: null };
        } catch (e) {
          return { value: null, error: `Not valid JSON: ${(e as Error).message}` };
        }
    }
  }, [metaMode, qTitle, qDesc, evDate, events, evNotes, evTz, evTitle, fTitle, fDate, fCategory, fLocation, fSummary, fNotes, fTags, cName, cDesc, cCollection, traits, jsonText]);

  /** Switches between the short form and every field, carrying over what was entered. */
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    if (next === 'full') {
      if (metaMode === 'quick') {
        // Title and description stay, as the JSON they already are.
        if (metadata.value) setJsonText(JSON.stringify(metadata.value, null, 2));
        setMetaMode(metadata.value ? 'json' : 'none');
      }
    } else {
      if (contentMode !== 'file' && contentMode !== 'text') {
        setContentMode('text');
        setContentType(CONTENT_TYPES.text);
      }
      setDelegate('');
      setParent('');
      setMetaMode('quick');
      if (finish === 'wallet') setFinish('direct');
    }
    setMode(next);
  };
  const takePicked = (f: Picked) => {
    if (file) URL.revokeObjectURL(file.url);
    setFile(f);
    setContentType(f.type);
    setContentMode('file');
  };

  // Auto metaprotocol and HTML for the news template.
  const mp = mpAuto && metaMode === 'events' ? newsMetaprotocol(evDate) : metaprotocol;
  const generatedHtml = autoHtml && metaMode === 'events' && metadata.value ? eventsToHtml(metadata.value as never) : null;

  // ---- Body ----
  const body = useMemo((): { bytes: Uint8Array; error: string | null } => {
    if (contentMode === 'delegate') return { bytes: new Uint8Array(0), error: null };
    if (contentMode === 'file') return file ? { bytes: file.bytes, error: null } : { bytes: new Uint8Array(0), error: 'Choose a file.' };
    const t = generatedHtml ?? text;
    if (contentMode === 'json') {
      try { JSON.parse(t); } catch (e) { return { bytes: utf8(t), error: `The content is not valid JSON: ${(e as Error).message}` }; }
    }
    if (!t) return { bytes: new Uint8Array(0), error: 'Write the content.' };
    return { bytes: utf8(t), error: null };
  }, [contentMode, file, text, generatedHtml]);

  const mdBytes = useMemo(() => {
    try { return metadataBytes(metadata.value); } catch { return 0; }
  }, [metadata.value]);

  // ---- Validation ----
  const errors: Record<string, string | null> = {
    body: body.error ?? (body.bytes.length > MAX_BODY ? `The content is ${bytes(body.bytes.length)}; the limit here is ${bytes(MAX_BODY)}.` : null),
    metadata: metadata.error,
    delegate: delegate && !validateId(delegate.trim().toLowerCase()) ? 'An inscription id looks like <txid>i0.' : contentMode === 'delegate' && !delegate ? 'Give the inscription whose content this one shows.' : null,
    parent: parent && !validateId(parent.trim().toLowerCase()) ? 'An inscription id looks like <txid>i0.' : null,
    destination: !destination ? 'Paste the address that should receive the inscription.' : net ? validateAddress(destination, net) : null,
    change: change && net ? validateAddress(change, net) : null,
    postage: !/^\d+$/.test(postage) || Number(postage) < MIN_POSTAGE ? `At least ${MIN_POSTAGE} boosts.` : null,
    feeRate: !(Number(feeRate) >= MIN_FEE_RATE) ? `At least ${MIN_FEE_RATE} boost/vB.` : null,
  };
  const valid = Object.values(errors).every((e) => !e);

  const input: InscriptionInput = {
    contentType: contentMode === 'delegate' ? null : contentType.trim() || null,
    body: body.bytes,
    metadata: metadata.value,
    metaprotocol: mp.trim() || null,
    delegate: delegate.trim().toLowerCase() || null,
    parents: parent.trim() ? [parent.trim().toLowerCase()] : [],
  };
  const est = useMemo(() => {
    if (!net || errors.body || errors.metadata || errors.delegate || errors.parent || errors.postage || errors.feeRate) return null;
    try {
      // A valid placeholder address keeps the estimate working before one is pasted.
      const dest = destination && !validateAddress(destination, net) ? destination : null;
      return estimate(input, { destination: dest ?? placeholderAddress(net), postage: Number(postage) }, Number(feeRate), net);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [net, body.bytes, metadata.value, mp, delegate, parent, destination, postage, feeRate, contentType, contentMode]);

  const warnings: ReactNode[] = [];
  if (mdBytes > METADATA_PUSH) warnings.push(<>The metadata is {mdBytes.toLocaleString()} bytes, over {METADATA_PUSH}. It is split across repeated tags, which ord-globalboost counts as a duplicate field: the inscription gets a negative number there and the 👹 cursed charm until the jubilee. Ordpool shows it normally. The Dec 14 2026 news inscription is like this.</>);
  if (parent) warnings.push(<>ord-globalboost reads one parent. A child needs its parent spent in the same transaction, so finish in the GlobalBoost Wallet, which holds the parent and keeps the child uncursed.</>);
  if (delegate) warnings.push(<>ord-globalboost does not know the delegate tag (it ignores it); Ordpool and ord 0.18+ show the delegate&apos;s content.</>);
  if (destination && net && !errors.destination && !isTaproot(destination, net)) warnings.push(<>Send inscriptions to an Ordinals (Taproot, {net.bech32}1p…) address, so wallets know not to spend the postage by accident.</>);
  if (body.bytes.length > 100_000) warnings.push(<>Large content: every byte is stored on chain and paid for.</>);

  const predictedCharms = [mdBytes > METADATA_PUSH || input.parents.length > 1 ? '👹 cursed (on ord-globalboost)' : null].filter(Boolean);

  const draft = () => ({
    app: 'ordpool-globalboost-inscribe-draft',
    version: 1,
    network: chain,
    contentType: input.contentType,
    contentBytes: body.bytes.length,
    metadata: metadata.value,
    metaprotocol: input.metaprotocol,
    delegate: input.delegate,
    parent: input.parents[0] ?? null,
    destination,
    postage: Number(postage),
    feeRate: Number(feeRate),
  });

  const previewText = generatedHtml ?? text;

  return (
    <>
      <div className="page-head">
        <div className="title">
          <span className="eyebrow">Create</span>
          <h1>Inscribe</h1>
          <p className="muted small" style={{ margin: 0, maxWidth: 820 }}>
            Simple puts a photo or a few words on the chain in a minute: choose it, give it a title if you like, press one button. Advanced has every field an inscription can carry: content of any kind, title, date, events with categories and places, tags, notes, traits, raw metadata, metaprotocol, delegate and parent.
            Inscribe directly from this page with a one-time key that never leaves your browser, in the burner wallet, or with the GlobalBoost Wallet. Fees are in boosts.
          </p>
        </div>
        <div className="nav-arrows">
          <Link className="btn sm" to="/inscribe?template=news">News template</Link>
          <Link className="btn sm" to="/news">Live news</Link>
        </div>
      </div>

      <div className="row">
        <Seg label="How much to fill in" value={mode} onChange={switchMode} options={[['quick', 'Simple'], ['full', 'Advanced']]} />
        <span className="small muted">{mode === 'quick' ? 'A photo or a few words, an optional title, one button. Pictures are made small on your device, and what the camera wrote into them is left out.' : 'Every field: content of any kind, news-style or collection metadata, tags, categories and places, metaprotocol, delegate and parent.'}</span>
      </div>

      {prefillNote && <div className="notice">{prefillNote}</div>}
      {chain && !net && <div className="notice warn">This explorer is on {chain}. Inscribing directly is available on mainnet and regtest; the wallet hand-off below still works.</div>}

      <div className="inscribe-layout">
        <div className="inscribe-form">
          {mode === 'quick' && (
            <QuickInscribe
              file={contentMode === 'file' ? file : null} text={contentMode === 'text' ? text : ''} net={net} fees={fees.data ?? null}
              title={qTitle} description={qDesc} destination={destination} feeRate={feeRate} errors={errors} mdBytes={mdBytes}
              onFile={takePicked}
              onText={(t) => { setContentMode('text'); setContentType(CONTENT_TYPES.text); setText(t); }}
              onTitle={setQTitle} onDescription={setQDesc} onDestination={setDestination} onFeeRate={setFeeRate}
              onAllFields={() => switchMode('full')}
            />
          )}
          {mode === 'full' && <>
          <Card title="1. Content">
            <Seg label="Kind of content" value={contentMode} onChange={(m) => { setContentMode(m); if (m !== 'file' && m !== 'delegate') setContentType(CONTENT_TYPES[m]); if (m === 'file' && file) setContentType(file.type); }}
              options={[['text', 'Text'], ['html', 'HTML'], ['json', 'JSON'], ['file', 'Image or file'], ['delegate', 'Delegate (no content)']]} />
            <div className="form-grid">
              {(contentMode === 'text' || contentMode === 'html' || contentMode === 'json') && (
                <>
                  {contentMode === 'html' && metaMode === 'events' && (
                    <label className="check wide"><input type="checkbox" checked={autoHtml} onChange={(e) => setAutoHtml(e.target.checked)} /> Build the page from the events below (keeps content and metadata in step)</label>
                  )}
                  <Field wide label={contentMode === 'html' ? 'HTML' : contentMode === 'json' ? 'JSON' : 'Text'} error={errors.body} hint={`${bytes(body.bytes.length)}. Every byte is stored on chain.`}>
                    <textarea className="input mono" rows={generatedHtml ? 8 : 10} value={previewText} readOnly={!!generatedHtml} onChange={(e) => setText(e.target.value)} spellCheck={contentMode === 'text'} placeholder={contentMode === 'html' ? '<!doctype html>…' : contentMode === 'json' ? '{"hello": "world"}' : 'Ownership, liberty, privacy.'} />
                  </Field>
                </>
              )}
              {contentMode === 'file' && (
                <Field wide label="File" error={errors.body} hint={file ? `${file.name} · ${bytes(file.bytes.length)}` : `Up to ${bytes(MAX_BODY)}. Larger pictures can be resized here; videos with the HandBrake resizer.`}>
                  <input className="input" type="file" onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const buf = new Uint8Array(await f.arrayBuffer());
                    if (file) URL.revokeObjectURL(file.url);
                    const type = guessType(f.name, f.type);
                    setFile({ name: f.name, type, bytes: buf, url: URL.createObjectURL(new Blob([buf], { type })) });
                    setContentType(type);
                  }} />
                </Field>
              )}
              {contentMode === 'file' && file && isImageType(file.type) && (
                <ImageResizer current={file} limit={MAX_BODY} onUse={(f) => {
                  URL.revokeObjectURL(file.url);
                  setFile({ ...f, url: URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.type })) });
                  setContentType(f.type);
                }} />
              )}
              {contentMode === 'file' && file && /^video\//i.test(file.type) && <VideoPrep current={file} limit={MAX_BODY} />}
              {contentMode !== 'delegate' && (
                <Field label="Content type" hint="How viewers show it.">
                  <input className="input mono" value={contentType} onChange={(e) => setContentType(e.target.value)} spellCheck={false} />
                </Field>
              )}
              <Field label="Delegate (optional)" error={errors.delegate} hint="Show another inscription's content instead of carrying your own.">
                <input className="input mono" value={delegate} onChange={(e) => setDelegate(e.target.value.trim())} placeholder="txid…i0" spellCheck={false} />
              </Field>
            </div>
          </Card>

          <Card title="2. Metadata">
            <Seg label="Metadata format" value={metaMode} onChange={(m) => {
              if (m === 'json' && metadata.value) setJsonText(JSON.stringify(metadata.value, null, 2));
              setMetaMode(m);
            }} options={[['none', 'None'], ['events', 'Events (news style)'], ['fields', 'Simple fields'], ['collection', 'Collection traits'], ['json', 'Raw JSON']]} />
            {metaMode === 'events' && (
              <div className="form-grid">
                <Field label="Title"><input className="input" value={evTitle} onChange={(e) => setEvTitle(e.target.value)} /></Field>
                <Field label="Date"><input className="input" type="date" value={evDate} onChange={(e) => setEvDate(e.target.value)} /></Field>
                <Field label="Time zone"><input className="input" value={evTz} onChange={(e) => setEvTz(e.target.value)} /></Field>
                <Field wide label="Notes"><input className="input" value={evNotes} onChange={(e) => setEvNotes(e.target.value)} placeholder="Sources, caveats" /></Field>
                <div className="wide events-editor">
                  {events.map((ev, i) => (
                    <fieldset key={i} className="event-edit">
                      <legend>Event {i + 1}</legend>
                      <div className="form-grid">
                        <Field wide label="Headline"><input className="input" value={ev.title} onChange={(e) => setEvents(events.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)))} /></Field>
                        <Field label="Category"><input className="input" value={ev.category} onChange={(e) => setEvents(events.map((x, k) => (k === i ? { ...x, category: e.target.value } : x)))} placeholder="Politics / Diplomacy" /></Field>
                        <Field label="Place"><input className="input" value={ev.location} onChange={(e) => setEvents(events.map((x, k) => (k === i ? { ...x, location: e.target.value } : x)))} placeholder="City, Country" /></Field>
                        <Field wide label="Summary"><textarea className="input" rows={2} value={ev.summary} onChange={(e) => setEvents(events.map((x, k) => (k === i ? { ...x, summary: e.target.value } : x)))} /></Field>
                      </div>
                      <div className="row">
                        <button type="button" className="btn sm" disabled={i === 0} onClick={() => { const n = [...events]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setEvents(n); }}>↑</button>
                        <button type="button" className="btn sm" disabled={i === events.length - 1} onClick={() => { const n = [...events]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setEvents(n); }}>↓</button>
                        <button type="button" className="btn sm" onClick={() => setEvents(events.length > 1 ? events.filter((_, k) => k !== i) : [emptyEvent()])}>Remove</button>
                      </div>
                    </fieldset>
                  ))}
                  <button type="button" className="btn sm" onClick={() => setEvents([...events, emptyEvent()])}>+ Add event</button>
                </div>
              </div>
            )}
            {metaMode === 'fields' && (
              <div className="form-grid">
                <Field label="Title"><input className="input" value={fTitle} onChange={(e) => setFTitle(e.target.value)} /></Field>
                <Field label="Date"><input className="input" type="date" value={fDate} onChange={(e) => setFDate(e.target.value)} /></Field>
                <Field label="Category"><input className="input" value={fCategory} onChange={(e) => setFCategory(e.target.value)} /></Field>
                <Field label="Place"><input className="input" value={fLocation} onChange={(e) => setFLocation(e.target.value)} /></Field>
                <Field wide label="Summary"><textarea className="input" rows={2} value={fSummary} onChange={(e) => setFSummary(e.target.value)} /></Field>
                <Field wide label="Notes"><input className="input" value={fNotes} onChange={(e) => setFNotes(e.target.value)} /></Field>
                <Field wide label="Tags" hint="Separated by commas."><input className="input" value={fTags} onChange={(e) => setFTags(e.target.value)} placeholder="liberty, privacy" /></Field>
              </div>
            )}
            {metaMode === 'collection' && (
              <div className="form-grid">
                <Field label="Name"><input className="input" value={cName} onChange={(e) => setCName(e.target.value)} /></Field>
                <Field label="Collection"><input className="input" value={cCollection} onChange={(e) => setCCollection(e.target.value)} /></Field>
                <Field wide label="Description"><textarea className="input" rows={2} value={cDesc} onChange={(e) => setCDesc(e.target.value)} /></Field>
                <div className="wide">
                  {traits.map((t, i) => (
                    <div key={i} className="row trait-row">
                      <input className="input sm" value={t.trait} onChange={(e) => setTraits(traits.map((x, k) => (k === i ? { ...x, trait: e.target.value } : x)))} placeholder="Trait (Background)" aria-label={`Trait ${i + 1}`} />
                      <input className="input sm" value={t.value} onChange={(e) => setTraits(traits.map((x, k) => (k === i ? { ...x, value: e.target.value } : x)))} placeholder="Value (Navy)" aria-label={`Value ${i + 1}`} />
                      <button type="button" className="btn sm" onClick={() => setTraits(traits.length > 1 ? traits.filter((_, k) => k !== i) : [{ trait: '', value: '' }])}>✕</button>
                    </div>
                  ))}
                  <button type="button" className="btn sm" onClick={() => setTraits([...traits, { trait: '', value: '' }])}>+ Add trait</button>
                </div>
              </div>
            )}
            {metaMode === 'json' && (
              <Field wide label="Metadata (JSON)" error={errors.metadata} hint="Converted to CBOR, as ord stores it.">
                <textarea className="input mono" rows={10} value={jsonText} onChange={(e) => setJsonText(e.target.value)} spellCheck={false} />
              </Field>
            )}
            {metaMode !== 'none' && !metadata.error && (
              <details className="json-preview" open={metaMode !== 'json'}>
                <summary className="small muted">Metadata as stored: {mdBytes.toLocaleString()} bytes of CBOR {mdBytes > METADATA_PUSH && <Badge tone="amber">over {METADATA_PUSH}</Badge>}</summary>
                <pre className="raw-view small">{JSON.stringify(metadata.value, null, 2)}</pre>
              </details>
            )}
            <div className="form-grid" style={{ marginTop: 12 }}>
              <Field wide label="Metaprotocol (optional)" hint={mpAuto && metaMode === 'events' ? 'Follows the date, like the daily news inscriptions.' : 'A public label that groups inscriptions; every inscription page links to all others with the same one.'}>
                <input className="input" value={mp} onChange={(e) => { setMpAuto(false); setMetaprotocol(e.target.value); }} placeholder="My collection" />
              </Field>
              {metaMode === 'events' && (
                <label className="check wide"><input type="checkbox" checked={mpAuto} onChange={(e) => { setMpAuto(e.target.checked); if (!e.target.checked) setMetaprotocol(newsMetaprotocol(evDate)); }} /> Use the daily news label (“Today&apos;s Events – {longDate(evDate)} | GlobalBoost Ordinal”)</label>
              )}
              <Field label="Parent inscription (optional)" error={errors.parent} hint="Wallet only: the parent must be spent with the child.">
                <input className="input mono" value={parent} onChange={(e) => setParent(e.target.value.trim())} placeholder="txid…i0" spellCheck={false} />
              </Field>
              <div className="field">
                <span>Charms</span>
                <span className="small">{predictedCharms.length ? predictedCharms.join(', ') : 'none expected'}</span>
                <span className="field-hint">Charms are given by ord, not written: 👹 for cursed envelopes, rarity charms for special boosts.</span>
              </div>
            </div>
            <p className="small dim" style={{ marginBottom: 0 }}>This tool writes inscriptions only. On-chain messages are reserved for the automated news flow for now.</p>
          </Card>

          <Card title="3. Receiver and fees">
            <div className="form-grid">
              <Field wide label="Receiving address" error={errors.destination} hint="An Ordinals (Taproot) address, such as one from the GlobalBoost Wallet's Ordinals screen.">
                <input className="input mono" value={destination} onChange={(e) => setDestination(e.target.value.trim())} placeholder={net ? `${net.bech32}1p…` : 'gb1p…'} spellCheck={false} />
              </Field>
              <Field label="Postage (boosts)" error={errors.postage} hint="Boosts that travel with the inscription.">
                <input className="input mono" inputMode="numeric" value={postage} onChange={(e) => setPostage(e.target.value.replace(/[^\d]/g, ''))} />
              </Field>
              <Field label="Fee rate (boost/vB)" error={errors.feeRate} hint={fees.data ? `Now: fast ${fees.data.fastestFee}, normal ${fees.data.halfHourFee}, slow ${fees.data.economyFee}.` : undefined}>
                <input className="input mono" inputMode="decimal" value={feeRate} onChange={(e) => setFeeRate(e.target.value.replace(/[^\d.]/g, ''))} />
              </Field>
              <Field wide label="Change address (optional)" error={errors.change} hint="If more than needed is sent to the commit address, the rest goes here (default: the receiving address).">
                <input className="input mono" value={change} onChange={(e) => setChange(e.target.value.trim())} spellCheck={false} />
              </Field>
            </div>
          </Card>
          </>}
        </div>

        <aside className="inscribe-side">
          <Card title="Preview">
            <div className="ins-viewer small-viewer">
              {contentMode === 'delegate' ? (
                delegate && validateId(delegate) ? <iframe src={contentUrl(delegate)} sandbox="allow-scripts" title="Delegate preview" /> : <div className="center-msg small">Shows the delegate&apos;s content.</div>
              ) : contentMode === 'file' && file ? (
                file.type.startsWith('image/') ? <img src={file.url} alt="Preview of the file" /> : <div className="center-msg small">{file.type}<br />{bytes(file.bytes.length)}</div>
              ) : contentMode === 'html' ? (
                <iframe srcDoc={previewText} sandbox="" title="HTML preview" />
              ) : (
                <pre className="text-preview" style={{ maxHeight: '100%', width: '100%', margin: 0 }}>{previewText || ' '}</pre>
              )}
            </div>
            {input.metaprotocol && <div className="small" style={{ marginTop: 8 }}><span className="dim">Metaprotocol:</span> {input.metaprotocol}</div>}
          </Card>

          <Card title="Cost">
            {est ? (
              <table className="kv">
                <tbody>
                  <tr><td>Reveal size</td><td>{est.vsize.toLocaleString()} vB</td></tr>
                  <tr><td>Reveal fee</td><td><Boosts value={est.fee} /></td></tr>
                  <tr><td>Postage</td><td><Boosts value={Number(postage)} /></td></tr>
                  <tr><td>To the commit address</td><td><b><Boosts value={est.commitAmount} /></b><div className="tiny dim"><Amount boosts={est.commitAmount} /></div></td></tr>
                </tbody>
              </table>
            ) : <div className="small dim">Fill in the content to see the cost.</div>}
            <p className="tiny dim" style={{ marginBottom: 0 }}>Plus the normal fee of the payment to the commit address (paid by your wallet).</p>
          </Card>

          {warnings.length > 0 && (
            <div className="notice warn">
              <ul className="plain-list">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}

          <Card title={mode === 'quick' ? 'Inscribe' : '4. Inscribe'}>
            <div className="tabs compact" role="tablist" style={{ marginBottom: 12 }}>
              <button role="tab" aria-selected={finish === 'direct'} className={finish === 'direct' ? 'active' : ''} onClick={() => setFinish('direct')}>Directly here</button>
              <button role="tab" aria-selected={finish === 'burner'} className={finish === 'burner' ? 'active' : ''} onClick={() => setFinish('burner')}>Burner</button>
              <button role="tab" aria-selected={finish === 'wallet'} className={finish === 'wallet' ? 'active' : ''} onClick={() => setFinish('wallet')}>GlobalBoost Wallet</button>
            </div>
            {finish === 'wallet' ? (
              <WalletHandoff input={input} metadata={metadata.value} contentName={contentMode === 'file' && file ? file.name : `inscription.${contentMode === 'html' ? 'html' : contentMode === 'json' ? 'json' : 'txt'}`} postage={postage} feeRate={feeRate} destination={destination} draft={draft} valid={!errors.body && !errors.metadata && !errors.delegate && !errors.parent} />
            ) : finish === 'burner' ? (
              <BurnerHandoff />
            ) : (
              <DirectInscribe chain={chain} input={input} valid={valid} title={metaMode === 'quick' ? qTitle : metaMode === 'events' ? evTitle : metaMode === 'fields' ? fTitle : metaMode === 'collection' ? cName : null}
                outputs={{ destination, postage: Number(postage), change: change || null }} feeRate={Number(feeRate)} errors={errors} />
            )}
          </Card>
        </aside>
      </div>
    </>
  );
}

/** What the burner calls its picture sizes (src/core/mint/resize.ts there). The rules are this explorer's resizer. */
const SIZES = {
  small: { label: 'Small', maxEdge: 640, quality: 0.74, maxBytes: 60_000 },
  standard: { label: 'Standard', maxEdge: 1200, quality: 0.82, maxBytes: 160_000 },
  large: { label: 'Large', maxEdge: 1800, quality: 0.88, maxBytes: MAX_BODY },
} as const;
type SizeId = keyof typeof SIZES | 'original';

/**
 * The short form: a photo or a few words, a title if you like, and where it
 * goes. A photo is made small in the browser (which also leaves out what the
 * camera wrote into it), the fee is the one the explorer recommends, and
 * everything else has a default. Every field is still there under "Advanced".
 */
function QuickInscribe(p: {
  file: Picked | null; text: string; net: { bech32: string } | null; fees: RecommendedFees | null;
  title: string; description: string; destination: string; feeRate: string; errors: Record<string, string | null>; mdBytes: number;
  onFile: (f: Picked) => void; onText: (t: string) => void; onTitle: (t: string) => void; onDescription: (t: string) => void;
  onDestination: (a: string) => void; onFeeRate: (r: string) => void; onAllFields: () => void;
}) {
  const burner = useBurner();
  const [original, setOriginal] = useState<File | null>(null);
  const [size, setSize] = useState<SizeId>('standard');
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [speed, setSpeed] = useState('Normal');
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const onFile = useRef(p.onFile);
  onFile.current = p.onFile;

  // Whenever a file or a size is chosen, make the version that will be inscribed.
  useEffect(() => {
    if (!original) return;
    let live = true;
    setBusy(true);
    setProblem(null);
    void (async () => {
      try {
        const type = guessType(original.name, original.type);
        // A still picture can be drawn again. Drawings and animations would be spoiled by that, so they are kept as they are.
        const still = isImageType(type) && type !== 'image/svg+xml' && type !== 'image/gif';
        if (still && size !== 'original') {
          const formats = await supportedFormats();
          const s = SIZES[size];
          const r = await resizeImage(original, original.name, { ...DEFAULT_OPTIONS, maxEdge: s.maxEdge, quality: s.quality, maxBytes: s.maxBytes, format: formats.includes('image/webp') ? 'image/webp' : 'image/jpeg' });
          if (!live) return;
          if (!r.fits) throw new Error(`This picture cannot be made smaller than ${bytes(r.bytes)} here. Try "Advanced", where the resizer has more settings.`);
          const buf = new Uint8Array(await r.blob.arrayBuffer());
          onFile.current({ name: r.name, type: r.type, bytes: buf, url: URL.createObjectURL(r.blob) });
          setNote(`Made small on your device: ${bytes(r.originalBytes)} became ${bytes(r.bytes)} (${r.width} × ${r.height}). What the camera wrote into the file, such as place, time and device, is left out.`);
        } else {
          if (original.size > MAX_BODY) throw new Error(`That file is ${bytes(original.size)}. An inscription here holds up to ${bytes(MAX_BODY)}${still ? ': choose a smaller size' : ''}.`);
          const buf = new Uint8Array(await original.arrayBuffer());
          if (!live) return;
          onFile.current({ name: original.name, type, bytes: buf, url: URL.createObjectURL(new Blob([buf], { type })) });
          setNote(still ? 'Kept exactly as it is. A photo from a camera or phone can carry the place, the time and the device in the file, and that would be public for good.' : `Kept exactly as it is (${bytes(original.size)}).`);
        }
      } catch (e) {
        if (live) setProblem((e as Error).message);
      } finally {
        if (live) setBusy(false);
      }
    })();
    return () => { live = false; };
  }, [original, size]);

  const take = (f: File | null | undefined) => {
    if (!f) return;
    setNote(null);
    setOriginal(f);
  };
  // Three speeds can share one rate on a quiet chain: the one that was pressed stays marked.
  const fee = (label: string, rate: number | undefined) => {
    const r = String(Math.max(MIN_FEE_RATE, Math.ceil(rate ?? MIN_FEE_RATE)));
    return <button type="button" key={label} className={speed === label && p.feeRate === r ? 'active' : ''} onClick={() => { setSpeed(label); p.onFeeRate(r); }}>{label} <span className="dim">{r}</span></button>;
  };
  const still = !!original && isImageType(guessType(original.name, original.type)) && !/svg|gif/.test(original.type);

  return (
    <Card title="A photo or a few words">
      <div className="quick-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files?.[0]); }} onPaste={(e) => { const f = [...e.clipboardData.files][0]; if (f) { e.preventDefault(); take(f); } }}>
        <div className="row">
          <button type="button" className="btn primary" onClick={() => camera.current?.click()}>Take a photo</button>
          <button type="button" className="btn" onClick={() => picker.current?.click()}>Choose a picture or file</button>
          <span className="small dim">or drop or paste one here</span>
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
          <input ref={picker} type="file" hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        {p.file ? (
          <div className="quick-picked">
            {p.file.type.startsWith('image/') && <img src={p.file.url} alt="What will be inscribed" />}
            <div className="small">
              <div><b>{p.file.name}</b> · {bytes(p.file.bytes.length)} · <span className="mono">{p.file.type}</span></div>
              {still && (
                <div className="seg" role="group" aria-label="Picture size" style={{ marginTop: 8 }}>
                  {(['small', 'standard', 'large', 'original'] as SizeId[]).map((id) => <button type="button" key={id} className={size === id ? 'active' : ''} onClick={() => setSize(id)}>{id === 'original' ? 'Original' : SIZES[id].label}</button>)}
                </div>
              )}
              {busy ? <div className="dim" style={{ marginTop: 8 }}>Working on the picture…</div> : note && <div className={size === 'original' && still ? 'amber' : 'muted'} style={{ marginTop: 8 }}>{note}</div>}
              <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => { setOriginal(null); setNote(null); p.onText(''); }}>Write words instead</button>
            </div>
          </div>
        ) : (
          <Field wide label="Or write a few words" error={original ? null : p.errors.body === 'Write the content.' ? null : p.errors.body} hint={`${bytes(utf8(p.text).length)}. Every byte is stored on the chain, for good.`}>
            <textarea className="input" rows={4} value={p.text} onChange={(e) => p.onText(e.target.value)} placeholder="Ownership, liberty, privacy." />
          </Field>
        )}
        {problem && <div className="notice error" style={{ marginTop: 10 }}>{problem}</div>}
      </div>

      <div className="form-grid">
        <Field label="Title (optional)" hint="Shown in galleries and on the market.">
          <input className="input" value={p.title} maxLength={120} onChange={(e) => p.onTitle(e.target.value)} />
        </Field>
        <Field label="Description (optional)" error={p.mdBytes > METADATA_PUSH ? `Title and description are ${p.mdBytes} bytes together; keep them under ${METADATA_PUSH}.` : null}>
          <input className="input" value={p.description} maxLength={400} onChange={(e) => p.onDescription(e.target.value)} />
        </Field>
        <Field wide label="Address that receives the inscription" error={p.destination ? p.errors.destination : null}
          hint={<>A Taproot address ({p.net?.bech32 ?? 'gb'}1p…). Using the burner? <BurnerLink to={burner.receive('bsty')} className="">Show my burner&apos;s address</BurnerLink> and paste it here.</>}>
          <input className="input mono" value={p.destination} onChange={(e) => p.onDestination(e.target.value.trim())} placeholder={`${p.net?.bech32 ?? 'gb'}1p…`} spellCheck={false} />
        </Field>
        <div className="field wide">
          <span>Network fee (boost/vB)</span>
          <div className="seg" role="group" aria-label="Network fee">
            {fee('Slow', p.fees?.economyFee)}
            {fee('Normal', p.fees?.halfHourFee)}
            {fee('Fast', p.fees?.fastestFee)}
          </div>
          <span className="field-hint">10,000 boosts travel with the inscription and stay yours. Anything else, from a parent to your own content type, is under <button type="button" className="link-btn" onClick={p.onAllFields}>Advanced</button>.</span>
        </div>
      </div>
    </Card>
  );
}

/** The third way to finish: do the whole thing in the burner wallet instead. */
function BurnerHandoff() {
  const burner = useBurner();
  return (
    <div>
      <ol className="small steps">
        <li>The burner opens on <b>Create an inscription</b>. Take the photo or write the words there.</li>
        <li>Look at it as the gallery will show it, with the cost next to the button.</li>
        <li>Hold once. The burner pays from its own balance, and the inscription lands in its gallery, ready to sell.</li>
      </ol>
      <div className="row">
        <BurnerLink to={burner.mint} className="btn primary">Create it in Burner</BurnerLink>
        <Link className="btn sm" to="/swap">Get BSTY first</Link>
      </div>
      <p className="tiny dim" style={{ marginBottom: 0 }}>A link cannot carry a picture, so what you chose on this page stays here: choose it again in the burner. The burner needs no recovery file, because it derives the one-time key from its own.</p>
    </div>
  );
}

function placeholderAddress(net: { bech32: string }): string {
  // A syntactically valid Taproot address used only to size the transaction before an address is entered.
  return net.bech32 === 'gb'
    ? 'gb1pftamyxuxg2yt5ulg8y8ng6u4yqufwfwhlvu9f2sxaas7vf6a55rq5dzpg9'
    : 'gbrt1peq5svhz3uz52fhgf90r4jqr4fw6twt8ffga06ah3hfvx9jamt09q0n3pjs';
}

function WalletHandoff({ input, metadata, contentName, postage, feeRate, destination, draft, valid }: {
  input: InscriptionInput; metadata: unknown | null; contentName: string; postage: string; feeRate: string; destination: string; draft: () => unknown; valid: boolean;
}) {
  const mdJson = metadata !== null ? JSON.stringify(metadata, null, 2) : '';
  const row = (label: string, value: string | null | undefined, copy = true) => (
    <tr><td>{label}</td><td>{value ? <span className="row" style={{ justifyContent: 'flex-end', gap: 4 }}><span className="mono small break">{value.length > 60 ? `${value.slice(0, 60)}…` : value}</span>{copy && <Copy text={value} />}</span> : <span className="dim">–</span>}</td></tr>
  );
  return (
    <div>
      <ol className="small steps">
        <li>Open the GlobalBoost Wallet and go to <b>Ordinals › Inscribe</b>. <a href="https://globalboost.ai/#wallet" target="_blank" rel="noopener">Get the wallet ↗</a></li>
        <li>Add the content file, then copy each field below into the same field in the wallet.</li>
        <li>The wallet signs with GlobalBoost Core, keeps a parent uncursed, and can schedule the broadcast.</li>
      </ol>
      <table className="kv">
        <tbody>
          {row('Content type', input.contentType)}
          {row('Metaprotocol', input.metaprotocol)}
          {row('Delegate', input.delegate)}
          {row('Parent', input.parents[0] ?? null)}
          {row('Receiver', destination)}
          {row('Postage', postage ? `${postage}` : null)}
          {row('Fee rate', feeRate ? `${feeRate}` : null)}
        </tbody>
      </table>
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn sm" disabled={!valid || input.body.length === 0} onClick={() => download(contentName, input.body, input.contentType ?? 'application/octet-stream')}>Download content</button>
        {mdJson && <span className="row" style={{ gap: 4 }}><span className="small muted">Metadata JSON</span><Copy text={mdJson} /></span>}
        <button className="btn sm" onClick={() => download('inscription-draft.json', JSON.stringify(draft(), null, 2), 'application/json')}>Download draft</button>
      </div>
    </div>
  );
}

type Step = 'idle' | 'save' | 'fund' | 'sent' | 'swept';

function DirectInscribe({ chain, input, valid, title, outputs, feeRate, errors }: {
  chain: ChainName | null; input: InscriptionInput; valid: boolean; title: string | null;
  outputs: { destination: string; postage: number; change: string | null }; feeRate: number; errors: Record<string, string | null>;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [step, setStep] = useState<Step>('idle');
  const [saved, setSaved] = useState(false);
  const [utxo, setUtxo] = useState<Utxo | null>(null);
  const [built, setBuilt] = useState<Built | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sweepTo, setSweepTo] = useState('');
  const [revealRate, setRevealRate] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const burner = useBurner();
  // The burner's Send screen, with the commit address and the exact amount filled in. Mainnet addresses only.
  const payFromBurner = session && chain === 'main' ? linkOrNull(() => burner.pay({ to: session.commitAddress, amount: session.estimate.commitAmount, memo: 'Inscription' })) : null;

  // Never leave keys behind when the tool is closed; warn before closing an unfinished session.
  useEffect(() => {
    if (!session || step === 'sent' || step === 'swept') return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [session, step]);

  // Watch the commit address for the payment (unconfirmed counts).
  useEffect(() => {
    if (!session || step !== 'fund' || utxo) return;
    let stop = false;
    const check = async () => {
      try {
        const r = await api<{ utxos: Utxo[] }>(`/address/${session.commitAddress}/utxo/pending`);
        const best = [...r.utxos].sort((a, b) => b.value - a.value)[0];
        if (best && !stop) setUtxo(best);
      } catch { /* keep polling */ }
    };
    void check();
    const t = setInterval(check, 4000);
    return () => { stop = true; clearInterval(t); };
  }, [session, step, utxo]);

  // Build the reveal as soon as the commit is paid.
  useEffect(() => {
    if (!session || !utxo || step !== 'fund') return;
    try {
      const rate = Number(revealRate) >= MIN_FEE_RATE ? Number(revealRate) : session.feeRate;
      setBuilt(buildReveal(session, utxo, rate));
      setError(null);
    } catch (e) {
      setBuilt(null);
      setError((e as Error).message);
    }
  }, [session, utxo, step, revealRate]);

  const start = () => {
    setError(null);
    try {
      if (!chain) throw new Error('Still loading the network.');
      const s = createSession(input, outputs, feeRate, chain, title);
      setSession(s);
      setSaved(false);
      setUtxo(null);
      setBuilt(null);
      setStep('save');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const broadcast = async (tx: Built, next: Step) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/tx`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hex: tx.hex }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `${res.status} ${res.statusText}`);
      setStep(next);
    } catch (e) {
      setError(`Broadcast failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const resume = async (f: File) => {
    try {
      if (!chain) throw new Error('Still loading the network.');
      const s = loadRecoveryFile(await f.text(), chain);
      setSession(s);
      setSaved(true);
      setUtxo(null);
      setBuilt(null);
      setStep('fund');
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!chain || !NETWORKS[chain]) return <div className="small dim">Inscribing directly is available on mainnet and regtest.</div>;

  return (
    <div className="direct">
      {step === 'idle' && (
        <>
          <ol className="small steps">
            <li>This page makes a one-time key in your browser and shows a commit address.</li>
            <li>You download a recovery file, then send the exact amount from any BSTY wallet.</li>
            <li>As soon as the payment appears (even unconfirmed), you reveal the inscription to your address.</li>
          </ol>
          <p className="tiny dim">The key is never sent anywhere and is not stored by the browser. Inscriptions with a parent need the wallet.</p>
          {!valid && <div className="small amber" style={{ marginBottom: 8 }}>Fix the fields marked above first{Object.entries(errors).filter(([, v]) => v).length ? `: ${Object.entries(errors).filter(([, v]) => v).map(([k]) => k).join(', ')}` : ''}.</div>}
          <div className="row">
            <button className="btn primary" disabled={!valid || input.parents.length > 0} onClick={start}>Start inscribing</button>
            <button className="btn sm" onClick={() => fileInput.current?.click()}>Resume from a recovery file</button>
            <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void resume(f); e.target.value = ''; }} />
          </div>
        </>
      )}

      {session && step === 'save' && (
        <>
          <p className="small">First save the recovery file. With it you can finish the reveal later, or get the boosts back, even if this tab closes.</p>
          <button className="btn primary" onClick={() => { download(`inscribe-recovery-${session.commitAddress.slice(-8)}.json`, recoveryFile(session), 'application/json'); setSaved(true); }}>Download recovery file</button>
          <label className="check" style={{ marginTop: 10 }}><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I saved it somewhere safe</label>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn" disabled={!saved} onClick={() => setStep('fund')}>Show the commit address</button>
            <button className="btn sm" onClick={() => { setSession(null); setStep('idle'); }}>Cancel</button>
          </div>
        </>
      )}

      {session && step === 'fund' && (
        <>
          <div className="pay-box">
            <div className="small muted">Send exactly</div>
            <div className="pay-amount"><Amount boosts={session.estimate.commitAmount} /> <Copy text={(session.estimate.commitAmount / 1e8).toFixed(8)} /></div>
            <div className="tiny dim">{session.estimate.commitAmount.toLocaleString()} boosts</div>
            <div className="small muted" style={{ marginTop: 10 }}>to</div>
            <div className="mono break pay-address">{session.commitAddress} <Copy text={session.commitAddress} /></div>
            {payFromBurner && !utxo && (
              <div className="row" style={{ marginTop: 10 }}>
                <BurnerLink to={payFromBurner} className="btn sm">Pay from Burner</BurnerLink>
                <span className="tiny dim">Opens the burner's Send screen with this address and amount filled in.</span>
              </div>
            )}
          </div>
          {!utxo ? (
            <p className="small muted"><span className="live-dot on" /> Waiting for the payment… keep this tab open, or come back with the recovery file.</p>
          ) : (
            <div className="small">
              <p>Payment seen: <Boosts value={utxo.value} /> in <Link to={`/tx/${utxo.txid}`} className="mono">{utxo.txid.slice(0, 12)}…</Link> ({utxo.confirmations ? `${utxo.confirmations} confirmations` : 'unconfirmed'}).</p>
              {built && (
                <table className="kv">
                  <tbody>
                    <tr><td>Inscription id</td><td className="mono small break">{built.inscriptionId}</td></tr>
                    <tr><td>Reveal fee</td><td><Boosts value={built.fee} /> ({(built.fee / built.vsize).toFixed(2)} boost/vB)</td></tr>
                    {built.outputs.map((o, i) => <tr key={i}><td>{i === 0 ? 'Inscription to' : 'Change to'}</td><td><span className="mono small break">{o.address}</span><div><Boosts value={o.amount} /></div></td></tr>)}
                  </tbody>
                </table>
              )}
              <Field label="Reveal fee rate (boost/vB)" hint="Lower it if the payment was short.">
                <input className="input sm mono" value={revealRate} placeholder={String(session.feeRate)} onChange={(e) => setRevealRate(e.target.value.replace(/[^\d.]/g, ''))} />
              </Field>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn primary" disabled={!built || busy} onClick={() => built && broadcast(built, 'sent')}>{busy ? 'Broadcasting…' : 'Reveal the inscription'}</button>
              </div>
              <details style={{ marginTop: 12 }}>
                <summary className="small muted">Get the boosts back instead (no inscription)</summary>
                <div className="row" style={{ marginTop: 8 }}>
                  <input className="input sm mono" value={sweepTo} onChange={(e) => setSweepTo(e.target.value.trim())} placeholder="Your BSTY address" aria-label="Address to sweep to" />
                  <button className="btn sm" disabled={!sweepTo || busy} onClick={async () => {
                    try {
                      const err = validateAddress(sweepTo, session.net);
                      if (err) throw new Error(err);
                      const tx = buildSweep(session, utxo, sweepTo, Number(revealRate) >= MIN_FEE_RATE ? Number(revealRate) : session.feeRate);
                      setBuilt(tx);
                      await broadcast(tx, 'swept');
                    } catch (e) { setError((e as Error).message); }
                  }}>Sweep back</button>
                </div>
              </details>
            </div>
          )}
        </>
      )}

      {session && step === 'sent' && built && (
        <div className="notice">
          <b>Revealed.</b> Your inscription is <Link to={`/inscription/${built.inscriptionId}`} className="mono break">{built.inscriptionId}</Link>. It shows here right away and gets its number when the block confirms.
          <div className="row" style={{ marginTop: 10 }}>
            <Link className="btn sm" to={`/inscription/${built.inscriptionId}`}>View inscription</Link>
            <Link className="btn sm" to={`/tx/${built.txid}`}>View transaction</Link>
            <Link className="btn sm" to={`/market/sell?inscription=${built.inscriptionId}`}>Sell it</Link>
            <button className="btn sm" onClick={() => { setSession(null); setStep('idle'); setBuilt(null); setUtxo(null); }}>Inscribe another</button>
          </div>
          <p className="tiny dim" style={{ marginBottom: 0 }}>The recovery file is no longer needed and can be deleted.</p>
        </div>
      )}

      {session && step === 'swept' && built && (
        <div className="notice">The boosts were sent back to <span className="mono break">{built.outputs[0].address}</span> in <Link to={`/tx/${built.txid}`} className="mono">{built.txid.slice(0, 12)}…</Link>.</div>
      )}

      {error && <div style={{ marginTop: 10 }}><ErrorBox error={error} /></div>}
    </div>
  );
}
