/**
 * Image resizer for inscription preparation.
 *
 * Adapted from the art loader of the BSTY Paper Wallet (`ninja.art` in
 * NetworksManager/BSTYPaperWallet): the file is read in the browser, decoded as
 * an image, never enlarged, drawn on a canvas with high-quality smoothing, and
 * either keeps its shape under a longest-side limit or fills ("cover") or fits
 * ("contain") a box. This version adds what an inscription needs on top: a
 * choice of output format and quality, and a byte budget that the result is
 * worked down to.
 *
 * Everything happens in this browser tab. No picture is sent anywhere.
 */

export type OutputFormat = 'image/webp' | 'image/jpeg' | 'image/png' | 'image/avif';
export type Fit = 'contain' | 'cover';

export interface Size { width: number; height: number }

export interface ResizeOptions {
  /** Longest side of the result in pixels (the paper wallet keeps 1800). */
  maxEdge: number;
  /** Fill or fit a box of this shape instead of keeping the picture's own shape. */
  box: (Size & { fit: Fit }) | null;
  format: OutputFormat;
  /** 0.05 to 1, for WebP, JPEG and AVIF. PNG is lossless and ignores it. */
  quality: number;
  /** Byte budget. Quality is lowered first, then the picture is made smaller. */
  maxBytes: number | null;
  /** Colour behind transparent pictures and around a fitted one (JPEG has no transparency). */
  background: string;
}

export const DEFAULT_OPTIONS: ResizeOptions = {
  maxEdge: 1200,
  box: null,
  format: 'image/webp',
  quality: 0.82,
  maxBytes: null,
  background: '#0C0A2A',
};

export const FORMAT_LABEL: Record<OutputFormat, string> = {
  'image/webp': 'WebP',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/avif': 'AVIF',
};
const EXTENSION: Record<OutputFormat, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/avif': 'avif' };
export const isLossy = (f: OutputFormat) => f !== 'image/png';

/** Where the picture is drawn, and on how large a canvas. */
export interface Placement {
  canvas: Size;
  draw: { x: number; y: number; width: number; height: number };
}

const px = (n: number) => Math.max(1, Math.round(n));

/**
 * Size of the result and where the source lands on it. `scale` (at most 1)
 * shrinks the whole result further; the byte budget uses it.
 */
export function plan(source: Size, opts: Pick<ResizeOptions, 'maxEdge' | 'box'>, scale = 1): Placement {
  const maxEdge = Math.max(1, opts.maxEdge);
  if (!opts.box) {
    // The paper wallet's rule: never enlarge, cap the longest side.
    const s = Math.min(1, maxEdge / Math.max(source.width, source.height)) * scale;
    const canvas = { width: px(source.width * s), height: px(source.height * s) };
    return { canvas, draw: { x: 0, y: 0, ...canvas } };
  }
  const { fit } = opts.box;
  let cw = opts.box.width * Math.min(1, maxEdge / Math.max(opts.box.width, opts.box.height));
  let ch = opts.box.height * Math.min(1, maxEdge / Math.max(opts.box.width, opts.box.height));
  // The paper wallet's cover/contain ratio.
  let ratio = fit === 'cover' ? Math.max(cw / source.width, ch / source.height) : Math.min(cw / source.width, ch / source.height);
  if (ratio > 1) {
    // The box is larger than the picture: shrink the box instead of enlarging the picture.
    cw /= ratio;
    ch /= ratio;
    ratio = 1;
  }
  cw *= scale;
  ch *= scale;
  ratio *= scale;
  const canvas = { width: px(cw), height: px(ch) };
  const w = source.width * ratio;
  const h = source.height * ratio;
  return { canvas, draw: { x: (canvas.width - w) / 2, y: (canvas.height - h) / 2, width: w, height: h } };
}

export interface BudgetResult<T> {
  result: T;
  scale: number;
  quality: number;
  fits: boolean;
  tries: number;
}

/**
 * Finds the best encoding within a byte budget: the asked quality first, then
 * the highest lower quality that fits, then a smaller picture. `encode` makes
 * one encoding at a scale and quality and reports its size.
 */
export async function fitBudget<T extends { size: number }>(
  encode: (scale: number, quality: number) => Promise<T>,
  opts: { quality: number; lossy: boolean; maxBytes: number | null; minQuality?: number; minScale?: number },
): Promise<BudgetResult<T>> {
  const minQuality = Math.min(opts.quality, opts.minQuality ?? 0.4);
  const minScale = opts.minScale ?? 0.08;
  let tries = 0;
  const run = async (scale: number, quality: number) => {
    tries++;
    return encode(scale, quality);
  };
  let scale = 1;
  let smallest: { result: T; scale: number; quality: number } | null = null;
  for (;;) {
    const first = await run(scale, opts.quality);
    if (opts.maxBytes === null || first.size <= opts.maxBytes) return { result: first, scale, quality: opts.quality, fits: true, tries };
    let low = { result: first, quality: opts.quality };
    if (opts.lossy && minQuality < opts.quality) {
      const floor = await run(scale, minQuality);
      low = { result: floor, quality: minQuality };
      if (floor.size <= opts.maxBytes) {
        // The lowest quality fits: look for the highest one that still does.
        let best = { result: floor, quality: minQuality };
        let lo = minQuality;
        let hi = opts.quality;
        for (let i = 0; i < 5 && hi - lo > 0.03; i++) {
          const mid = (lo + hi) / 2;
          const r = await run(scale, mid);
          if (r.size <= opts.maxBytes) { best = { result: r, quality: mid }; lo = mid; } else hi = mid;
        }
        return { result: best.result, scale, quality: best.quality, fits: true, tries };
      }
    }
    if (!smallest || low.result.size < smallest.result.size) smallest = { result: low.result, scale, quality: low.quality };
    // Bytes follow the pixel count, so aim the next size at the budget with a margin.
    const next = scale * Math.min(0.9, Math.sqrt(opts.maxBytes / low.result.size) * 0.95);
    if (next < minScale || tries > 40) return { ...smallest, fits: false, tries };
    scale = next;
  }
}

/** "photo.final.PNG" resized to WebP is "photo.final.webp". */
export function resizedName(name: string, format: OutputFormat): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name || 'image';
  return `${base}.${EXTENSION[format]}`;
}

export const isImageType = (type: string) => /^image\//i.test(type);

// ---- browser side ----

export interface Decoded extends Size {
  image: CanvasImageSource;
  release: () => void;
}

/** Decodes a picture file the way the paper wallet does, with its messages. */
export function decodeImage(file: Blob): Promise<Decoded> {
  return new Promise((resolve, reject) => {
    if (file.type && !isImageType(file.type)) {
      reject(new Error('That file is not a picture. PNG, JPG, WebP, GIF, AVIF and SVG files work.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      // An SVG without a size of its own gets the paper wallet's default.
      resolve({ image: img, width: img.naturalWidth || 1200, height: img.naturalHeight || 1200, release: () => URL.revokeObjectURL(url) });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This browser can't open that picture. Save it as a PNG or JPG and try again."));
    };
    img.src = url;
  });
}

function newCanvas(size: Size): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size.width;
  c.height = size.height;
  return c;
}

/** Draws the source at the placement. Large reductions go down in halves, which keeps fine detail cleaner. */
function render(src: Decoded, p: Placement, background: string | null): HTMLCanvasElement {
  let image: CanvasImageSource = src.image;
  let w = src.width;
  let h = src.height;
  while (p.draw.width < w / 2 && p.draw.height < h / 2 && w > 2 && h > 2) {
    const half = newCanvas({ width: px(w / 2), height: px(h / 2) });
    const hc = half.getContext('2d')!;
    hc.imageSmoothingQuality = 'high';
    hc.drawImage(image, 0, 0, half.width, half.height);
    image = half;
    w = half.width;
    h = half.height;
  }
  const canvas = newCanvas(p.canvas);
  const ctx = canvas.getContext('2d')!;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, p.draw.x, p.draw.y, p.draw.width, p.draw.height);
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, type: OutputFormat, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      // A browser that cannot write the format silently writes PNG instead.
      if (!b || b.type !== type) reject(new Error(`This browser can't save ${FORMAT_LABEL[type]} pictures. Choose another format.`));
      else resolve(b);
    }, type, quality);
  });
}

let formatsCache: Promise<OutputFormat[]> | null = null;

/** The formats this browser can write. PNG and JPEG always work. */
export function supportedFormats(): Promise<OutputFormat[]> {
  formatsCache ??= (async () => {
    const out: OutputFormat[] = [];
    const dot = newCanvas({ width: 2, height: 2 });
    dot.getContext('2d')!.fillRect(0, 0, 2, 2);
    for (const f of ['image/webp', 'image/avif'] as OutputFormat[]) {
      try { await toBlob(dot, f, 0.8); out.push(f); } catch { /* not supported */ }
    }
    return [...out, 'image/jpeg', 'image/png'];
  })();
  return formatsCache;
}

export interface ResizeResult extends Size {
  name: string;
  type: OutputFormat;
  blob: Blob;
  bytes: number;
  originalBytes: number;
  original: Size;
  quality: number;
  /** Extra shrink applied to meet the byte budget (1 when none was needed). */
  scale: number;
  /** False when even the smallest attempt is over the budget. */
  fits: boolean;
}

export async function resizeImage(file: Blob, name: string, opts: ResizeOptions): Promise<ResizeResult> {
  const src = await decodeImage(file);
  try {
    const source = { width: src.width, height: src.height };
    // JPEG cannot be transparent, and a fitted picture has margins: both need a colour behind them.
    const background = opts.format === 'image/jpeg' || opts.box?.fit === 'contain' ? opts.background : null;
    let last: Placement = plan(source, opts);
    const found = await fitBudget(
      async (scale, quality) => {
        last = plan(source, opts, scale);
        const blob = await toBlob(render(src, last, background), opts.format, quality);
        return { size: blob.size, blob, placement: last };
      },
      { quality: opts.quality, lossy: isLossy(opts.format), maxBytes: opts.maxBytes },
    );
    const { blob, placement } = found.result;
    return {
      name: resizedName(name, opts.format),
      type: opts.format,
      blob,
      bytes: blob.size,
      originalBytes: file.size,
      original: source,
      width: placement.canvas.width,
      height: placement.canvas.height,
      quality: found.quality,
      scale: found.scale,
      fits: found.fits,
    };
  } finally {
    src.release();
  }
}

export interface BatchItem {
  name: string;
  result: ResizeResult | null;
  error: string | null;
}

/** Resizes several pictures with the same settings, one after another. */
export async function resizeMany(files: File[], opts: ResizeOptions, onItem?: (done: number, item: BatchItem) => void): Promise<BatchItem[]> {
  const out: BatchItem[] = [];
  for (const f of files) {
    let item: BatchItem;
    try {
      item = { name: f.name, result: await resizeImage(f, f.name, opts), error: null };
    } catch (err) {
      item = { name: f.name, result: null, error: (err as Error).message };
    }
    out.push(item);
    onItem?.(out.length, item);
  }
  return out;
}
