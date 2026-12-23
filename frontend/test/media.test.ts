import { describe, it, expect } from 'vitest';
import { fitBudget, plan, resizedName, isImageType } from '../src/lib/imageResize';
import { videoCommand, quoteArg, sizeArg, DEFAULT_VIDEO_OPTIONS } from '../src/lib/videoCommand';

describe('image resizer: size plan', () => {
  it('keeps the shape, caps the longest side and never enlarges', () => {
    expect(plan({ width: 4000, height: 3000 }, { maxEdge: 1200, box: null })).toEqual({ canvas: { width: 1200, height: 900 }, draw: { x: 0, y: 0, width: 1200, height: 900 } });
    expect(plan({ width: 600, height: 900 }, { maxEdge: 1200, box: null }).canvas).toEqual({ width: 600, height: 900 });
    expect(plan({ width: 3000, height: 4000 }, { maxEdge: 1800, box: null }).canvas).toEqual({ width: 1350, height: 1800 });
    // the byte budget shrinks the whole result
    expect(plan({ width: 4000, height: 3000 }, { maxEdge: 1200, box: null }, 0.5).canvas).toEqual({ width: 600, height: 450 });
    expect(plan({ width: 5, height: 5000 }, { maxEdge: 100, box: null }).canvas).toEqual({ width: 1, height: 100 });
  });

  it('fills a box (cover): the canvas is the box and the picture overflows evenly', () => {
    const p = plan({ width: 4000, height: 2000 }, { maxEdge: 2000, box: { width: 1000, height: 1000, fit: 'cover' } });
    expect(p.canvas).toEqual({ width: 1000, height: 1000 });
    expect(p.draw).toEqual({ x: -500, y: 0, width: 2000, height: 1000 });
  });

  it('fits inside a box (contain): the picture is centred with margins', () => {
    const p = plan({ width: 4000, height: 2000 }, { maxEdge: 2000, box: { width: 1000, height: 1000, fit: 'contain' } });
    expect(p.canvas).toEqual({ width: 1000, height: 1000 });
    expect(p.draw).toEqual({ x: 0, y: 250, width: 1000, height: 500 });
  });

  it('shrinks the box instead of enlarging a small picture', () => {
    const cover = plan({ width: 400, height: 200 }, { maxEdge: 2000, box: { width: 1000, height: 1000, fit: 'cover' } });
    expect(cover.canvas).toEqual({ width: 200, height: 200 });
    expect(cover.draw).toEqual({ x: -100, y: 0, width: 400, height: 200 });
    const contain = plan({ width: 400, height: 200 }, { maxEdge: 2000, box: { width: 1000, height: 1000, fit: 'contain' } });
    expect(contain.canvas).toEqual({ width: 400, height: 400 });
    expect(contain.draw.width).toBe(400);
    // the longest-side cap applies to the box too
    expect(plan({ width: 4000, height: 4000 }, { maxEdge: 500, box: { width: 1000, height: 2000, fit: 'cover' } }).canvas).toEqual({ width: 250, height: 500 });
  });
});

describe('image resizer: byte budget', () => {
  // A stand-in encoder: bytes grow with the pixel count and with quality.
  const encoder = (full: number, log: [number, number][] = []) => async (scale: number, quality: number) => {
    log.push([scale, quality]);
    return { size: Math.round(full * scale * scale * (0.2 + quality)) };
  };

  it('keeps the asked quality when it already fits, or when there is no budget', async () => {
    const a = await fitBudget(encoder(100_000), { quality: 0.8, lossy: true, maxBytes: 380_000 });
    expect(a).toMatchObject({ scale: 1, quality: 0.8, fits: true, tries: 1 });
    const b = await fitBudget(encoder(10_000_000), { quality: 0.8, lossy: true, maxBytes: null });
    expect(b).toMatchObject({ scale: 1, quality: 0.8, fits: true, tries: 1 });
  });

  it('lowers the quality before it shrinks the picture', async () => {
    const r = await fitBudget(encoder(450_000), { quality: 0.9, lossy: true, maxBytes: 380_000 });
    expect(r.fits).toBe(true);
    expect(r.scale).toBe(1);
    expect(r.quality).toBeLessThan(0.9);
    expect(r.quality).toBeGreaterThan(0.55); // the highest quality that fits is about 0.64
    expect(r.result.size).toBeLessThanOrEqual(380_000);
  });

  it('shrinks the picture when the lowest quality is still too large', async () => {
    const r = await fitBudget(encoder(5_000_000), { quality: 0.8, lossy: true, maxBytes: 380_000 });
    expect(r.fits).toBe(true);
    expect(r.scale).toBeLessThan(1);
    expect(r.result.size).toBeLessThanOrEqual(380_000);
    expect(r.result.size).toBeGreaterThan(200_000); // it does not overshoot far below the budget
  });

  it('a lossless format only changes size', async () => {
    const log: [number, number][] = [];
    const r = await fitBudget(encoder(3_000_000, log), { quality: 1, lossy: false, maxBytes: 380_000 });
    expect(r.fits).toBe(true);
    expect(log.every(([, q]) => q === 1)).toBe(true);
    expect(r.scale).toBeLessThan(0.5);
  });

  it('reports the smallest attempt when nothing fits', async () => {
    const r = await fitBudget(async () => ({ size: 999_999 }), { quality: 0.8, lossy: true, maxBytes: 1000 });
    expect(r.fits).toBe(false);
    expect(r.result.size).toBe(999_999);
    expect(r.tries).toBeLessThan(45);
  });
});

describe('image resizer: names and types', () => {
  it('renames to the output format', () => {
    expect(resizedName('photo.final.PNG', 'image/webp')).toBe('photo.final.webp');
    expect(resizedName('scan', 'image/jpeg')).toBe('scan.jpg');
    expect(resizedName('.hidden', 'image/png')).toBe('.hidden.png');
    expect(resizedName('', 'image/avif')).toBe('image.avif');
  });
  it('recognises pictures', () => {
    expect(isImageType('image/svg+xml')).toBe(true);
    expect(isImageType('video/mp4')).toBe(false);
  });
});

describe('video resizer command', () => {
  it('shows only what differs from the defaults, plus the size target', () => {
    expect(videoCommand('clip.mp4', DEFAULT_VIDEO_OPTIONS)).toBe('node tools/video-resizer/resize-video.mjs clip.mp4 --target-size 380k');
    expect(videoCommand('clip.mp4', { codec: 'av1', targetBytes: 250_500, fps: 15, audio: 'opus', hw: 'auto', duration: 10 }))
      .toBe('node tools/video-resizer/resize-video.mjs clip.mp4 --codec av1 --target-size 250500 --fps 15 --audio opus --hw auto --duration 10');
  });
  it('quotes file names so nothing in them runs as a command', () => {
    expect(quoteArg('my clip (1).mov')).toBe("'my clip (1).mov'");
    expect(quoteArg("it's; rm -rf ~.mp4")).toBe("'it'\\''s; rm -rf ~.mp4'");
    expect(quoteArg('$(whoami).mp4')).toBe("'$(whoami).mp4'");
    expect(videoCommand('', DEFAULT_VIDEO_OPTIONS)).toContain(' video.mp4 ');
    expect(sizeArg(380_000)).toBe('380k');
  });
});
