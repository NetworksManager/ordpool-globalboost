/**
 * Media preparation for the inscribe tool: the image resizer (runs in this
 * browser) and the video helper (builds the command for the local HandBrake
 * resizer). Nothing here talks to a server.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { bytes } from '../lib/format';
import {
  DEFAULT_OPTIONS, FORMAT_LABEL, isLossy, resizeImage, resizeMany, supportedFormats,
  type BatchItem, type Fit, type OutputFormat, type ResizeOptions, type ResizeResult,
} from '../lib/imageResize';
import { DEFAULT_VIDEO_OPTIONS, videoCommand, type VideoCommandOptions } from '../lib/videoCommand';
import { SOURCE_URL } from '../lib/links';

export interface PickedFile { name: string; type: string; bytes: Uint8Array }

function save(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const describe = (r: ResizeResult) =>
  `${r.width}×${r.height} ${FORMAT_LABEL[r.type]}${isLossy(r.type) ? ` at quality ${Math.round(r.quality * 100)}` : ''}`;

type Shape = 'keep' | Fit;

export function ImageResizer({ current, limit, onUse }: { current: PickedFile; limit: number; onUse: (f: PickedFile) => void }) {
  const [formats, setFormats] = useState<OutputFormat[]>(['image/jpeg', 'image/png']);
  const [format, setFormat] = useState<OutputFormat>('image/jpeg');
  const [maxEdge, setMaxEdge] = useState(String(DEFAULT_OPTIONS.maxEdge));
  const [quality, setQuality] = useState(Math.round(DEFAULT_OPTIONS.quality * 100));
  const [shape, setShape] = useState<Shape>('keep');
  const [boxW, setBoxW] = useState('1000');
  const [boxH, setBoxH] = useState('1000');
  const [budget, setBudget] = useState(true);
  const [budgetKb, setBudgetKb] = useState(String(Math.floor(limit / 1000)));
  const [background, setBackground] = useState(DEFAULT_OPTIONS.background);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResizeResult | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [batch, setBatch] = useState<BatchItem[]>([]);
  const [batchTotal, setBatchTotal] = useState(0);
  const batchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void supportedFormats().then((f) => {
      if (!live) return;
      setFormats(f);
      setFormat(f[0]);
    });
    return () => { live = false; };
  }, []);

  // A new source picture makes the last result stale.
  useEffect(() => { setResult(null); setError(null); }, [current]);
  useEffect(() => {
    if (!result) { setPreview(null); return; }
    const url = URL.createObjectURL(result.blob);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);

  const options = useMemo<ResizeOptions | null>(() => {
    const edge = Number(maxEdge);
    const w = Number(boxW);
    const h = Number(boxH);
    const kb = Number(budgetKb);
    if (!(edge >= 16 && edge <= 8192)) return null;
    if (shape !== 'keep' && !(w >= 16 && h >= 16 && w <= 8192 && h <= 8192)) return null;
    if (budget && !(kb > 0)) return null;
    return {
      maxEdge: Math.round(edge),
      box: shape === 'keep' ? null : { width: Math.round(w), height: Math.round(h), fit: shape },
      format,
      quality: quality / 100,
      maxBytes: budget ? Math.round(kb * 1000) : null,
      background,
    };
  }, [maxEdge, boxW, boxH, budgetKb, shape, budget, format, quality, background]);

  const go = async () => {
    if (!options) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await resizeImage(new Blob([current.bytes as BlobPart], { type: current.type }), current.name, options));
    } catch (err) {
      setResult(null);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const use = async (r: ResizeResult) => onUse({ name: r.name, type: r.type, bytes: new Uint8Array(await r.blob.arrayBuffer()) });

  const runBatch = async (files: File[]) => {
    if (!options || files.length === 0) return;
    setBusy(true);
    setBatch([]);
    setBatchTotal(files.length);
    try {
      await resizeMany(files, options, (_done, item) => setBatch((b) => [...b, item]));
    } finally {
      setBusy(false);
    }
  };

  const needsBackground = format === 'image/jpeg' || shape === 'contain';
  const animated = /gif/i.test(current.type);

  return (
    <div className="media-prep wide">
      <div className="media-prep-head">
        <strong>Resize the picture</strong>
        <span className="small dim">Done in this browser. The picture is not uploaded.</span>
      </div>
      <div className="media-grid">
        <label className="field"><span className="label">Longest side (px)</span>
          <input className="input" type="number" min={16} max={8192} step={1} value={maxEdge} onChange={(e) => setMaxEdge(e.target.value)} />
        </label>
        <label className="field"><span className="label">Format</span>
          <select className="input" value={format} onChange={(e) => setFormat(e.target.value as OutputFormat)}>
            {formats.map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}{f === 'image/png' ? ' (lossless)' : ''}</option>)}
          </select>
        </label>
        <label className="field"><span className="label">Quality {isLossy(format) ? quality : 'n/a'}</span>
          <input type="range" min={30} max={100} step={1} value={quality} disabled={!isLossy(format)} onChange={(e) => setQuality(Number(e.target.value))} />
        </label>
        <label className="field"><span className="label">Shape</span>
          <select className="input" value={shape} onChange={(e) => setShape(e.target.value as Shape)}>
            <option value="keep">Keep the picture's shape</option>
            <option value="cover">Fill a box (crops the edges)</option>
            <option value="contain">Fit inside a box (adds margins)</option>
          </select>
        </label>
        {shape !== 'keep' && (
          <label className="field"><span className="label">Box (width × height)</span>
            <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
              <input className="input" type="number" min={16} max={8192} value={boxW} onChange={(e) => setBoxW(e.target.value)} aria-label="Box width" />
              <span className="dim">×</span>
              <input className="input" type="number" min={16} max={8192} value={boxH} onChange={(e) => setBoxH(e.target.value)} aria-label="Box height" />
            </span>
          </label>
        )}
        {needsBackground && (
          <label className="field"><span className="label">Background</span>
            <input className="input" type="color" value={background} onChange={(e) => setBackground(e.target.value)} style={{ padding: 2, height: 38 }} />
          </label>
        )}
        <label className="field"><span className="label">Size limit</span>
          <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <input type="checkbox" checked={budget} onChange={(e) => setBudget(e.target.checked)} aria-label="Keep under a size limit" />
            <input className="input" type="number" min={1} step={1} value={budgetKb} disabled={!budget} onChange={(e) => setBudgetKb(e.target.value)} aria-label="Size limit in kB" />
            <span className="dim small">kB</span>
          </span>
        </label>
      </div>
      {animated && <p className="small dim" style={{ margin: '8px 0 0' }}>An animated GIF becomes a still picture when it is resized.</p>}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn sm primary" disabled={busy || !options} onClick={() => void go()}>{busy ? 'Working…' : 'Resize'}</button>
        <button className="btn sm" disabled={busy || !options} onClick={() => batchInput.current?.click()}>Resize several pictures…</button>
        <input ref={batchInput} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void runBatch(files); }} />
        {!options && <span className="small" style={{ color: '#ffb3bc' }}>Check the numbers above.</span>}
      </div>
      {error && <div className="notice error" style={{ marginTop: 10 }}>{error}</div>}
      {result && (
        <div className="media-result">
          {preview && <img src={preview} alt="Resized preview" />}
          <div>
            <div><strong>{bytes(result.originalBytes)} → {bytes(result.bytes)}</strong></div>
            <div className="small muted">{result.original.width}×{result.original.height} → {describe(result)}</div>
            {!result.fits && <div className="small" style={{ color: '#ffe0a3' }}>Still over the size limit. Try a smaller longest side or a lower quality.</div>}
            {result.scale < 1 && result.fits && <div className="small dim">Made smaller than asked to stay under the limit.</div>}
            {result.bytes >= result.originalBytes && <div className="small" style={{ color: '#ffe0a3' }}>This is not smaller than the file you chose. Keep the original, or try another format.</div>}
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn sm primary" onClick={() => void use(result)}>Use this picture</button>
              <button className="btn sm" onClick={() => save(result.name, result.blob)}>Download</button>
            </div>
          </div>
        </div>
      )}
      {batchTotal > 0 && (
        <div className="media-batch">
          <div className="row small">
            <strong>{batch.length} of {batchTotal} resized</strong>
            <span className="spacer" />
            <button className="btn sm" disabled={busy || !batch.some((b) => b.result)} onClick={() => batch.forEach((b, i) => b.result && setTimeout(() => save(b.result!.name, b.result!.blob), i * 250))}>Download all</button>
          </div>
          {batch.map((b, i) => (
            <div className="media-batch-row small" key={`${b.name}:${i}`}>
              <span className="break">{b.name}</span>
              {b.result ? (
                <>
                  <span className="muted">{bytes(b.result.originalBytes)} → {bytes(b.result.bytes)} · {describe(b.result)}{b.result.fits ? '' : ' · over the limit'}</span>
                  <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                    <button className="btn sm" onClick={() => void use(b.result!)}>Use</button>
                    <button className="btn sm" onClick={() => save(b.result!.name, b.result!.blob)}>Download</button>
                  </span>
                </>
              ) : <span style={{ color: '#ffb3bc' }}>{b.error}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function VideoPrep({ current, limit }: { current: PickedFile; limit: number }) {
  const [o, setO] = useState<VideoCommandOptions>({ ...DEFAULT_VIDEO_OPTIONS, targetBytes: limit });
  const [copied, setCopied] = useState(false);
  const command = videoCommand(current.name, o);
  const over = current.bytes.length > limit;
  const set = <K extends keyof VideoCommandOptions>(k: K, v: VideoCommandOptions[K]) => { setO((p) => ({ ...p, [k]: v })); setCopied(false); };
  return (
    <div className="media-prep wide">
      <div className="media-prep-head">
        <strong>{over ? 'This video is too large to inscribe as it is' : 'This video fits'}</strong>
        <span className="small dim">{bytes(current.bytes.length)} of {bytes(limit)}</span>
      </div>
      <p className="small muted" style={{ margin: '6px 0 10px' }}>
        Videos are resized on your own computer with HandBrake, so the file stays private. Run this command in a copy of the{' '}
        <a href={`${SOURCE_URL}/tree/main/tools/video-resizer`} target="_blank" rel="noreferrer">explorer's source</a>, then choose the file it writes (<code>.inscribe.mp4</code>) here.
      </p>
      <div className="media-grid">
        <label className="field"><span className="label">Codec</span>
          <select className="input" value={o.codec} onChange={(e) => set('codec', e.target.value as VideoCommandOptions['codec'])}>
            <option value="h265">H.265 (small)</option>
            <option value="av1">AV1 (smallest, slow)</option>
            <option value="h264">H.264 (plays everywhere)</option>
          </select>
        </label>
        <label className="field"><span className="label">Target size (kB)</span>
          <input className="input" type="number" min={20} step={1} value={Math.round(o.targetBytes / 1000)} onChange={(e) => set('targetBytes', Math.max(1, Number(e.target.value) || 0) * 1000)} />
        </label>
        <label className="field"><span className="label">Frames per second</span>
          <input className="input" type="number" min={5} max={60} step={1} value={o.fps} onChange={(e) => set('fps', Math.max(1, Number(e.target.value) || 24))} />
        </label>
        <label className="field"><span className="label">Sound</span>
          <select className="input" value={o.audio} onChange={(e) => set('audio', e.target.value as VideoCommandOptions['audio'])}>
            <option value="none">No sound</option>
            <option value="aac">AAC</option>
            <option value="opus">Opus</option>
          </select>
        </label>
        <label className="field"><span className="label">Keep only (seconds)</span>
          <input className="input" type="number" min={0} step={1} placeholder="whole video" value={o.duration ?? ''} onChange={(e) => set('duration', e.target.value === '' ? null : Number(e.target.value))} />
        </label>
        <label className="field"><span className="label">Hardware encoder</span>
          <select className="input" value={o.hw} onChange={(e) => set('hw', e.target.value as VideoCommandOptions['hw'])}>
            <option value="off">Off (smallest file)</option>
            <option value="auto">Use it when available (faster)</option>
          </select>
        </label>
      </div>
      <pre className="media-command">{command}</pre>
      <div className="row">
        <button className="btn sm" onClick={() => { void navigator.clipboard?.writeText(command).then(() => setCopied(true)); }}>{copied ? 'Copied' : 'Copy command'}</button>
        <span className="small dim">Needs HandBrake CLI. A short clip (5 to 15 seconds) looks best at this size.</span>
      </div>
    </div>
  );
}
