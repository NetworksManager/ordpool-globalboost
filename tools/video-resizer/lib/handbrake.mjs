/**
 * Video resizer for inscription preparation, built on HandBrake's command line
 * tool (HandBrakeCLI). Everything runs on this computer: the video is never
 * uploaded anywhere.
 *
 * The functions in the first half are pure (settings in, HandBrakeCLI arguments
 * out) so they can be tested without HandBrake installed.
 */
import { spawn } from 'node:child_process';
import { stat, rename, rm } from 'node:fs/promises';

/** The inscribe tool on Ordpool accepts content up to this many bytes. */
export const INSCRIBE_LIMIT = 380_000;

export const DEFAULTS = Object.freeze({
  /** h265 (HEVC), av1 or h264. */
  codec: 'h265',
  /** Size to aim for, in bytes. Ignored when `quality` is set. */
  targetBytes: INSCRIBE_LIMIT,
  /** Constant quality (RF/CRF) instead of a size target. Lower is better and larger. */
  quality: null,
  /** Longest allowed width and height in pixels. null picks them from the bitrate. */
  maxWidth: null,
  maxHeight: null,
  /** Frames per second ceiling. The source rate is kept when it is lower. */
  fps: 24,
  /** none, aac or opus. */
  audio: 'none',
  audioKbps: 24,
  /** off, auto, nvenc, qsv, vt, vce or mf. */
  hw: 'off',
  /** Encoder preset (speed against compression). null uses a sensible one per encoder. */
  preset: null,
  /** Two encoding passes for a size target (software encoders only). */
  multiPass: true,
  /** 10-bit video. Smoother gradients at low bitrates, less widely playable. */
  tenBit: false,
  /** mp4, mkv or webm. */
  container: 'mp4',
  /** How many times to re-encode to land under the size target. */
  attempts: 4,
  /** auto, none, or top:bottom:left:right. */
  crop: 'auto',
  /** Optional trim in seconds. */
  start: null,
  duration: null,
});

const SOFTWARE = { h265: 'x265', av1: 'svt_av1', h264: 'x264' };
const SOFTWARE_10BIT = { h265: 'x265_10bit', av1: 'svt_av1_10bit', h264: 'x264_10bit' };
const HARDWARE = {
  h265: { nvenc: 'nvenc_h265', qsv: 'qsv_h265', vt: 'vt_h265', vce: 'vce_h265', mf: 'mf_h265' },
  av1: { nvenc: 'nvenc_av1', qsv: 'qsv_av1', vce: 'vce_av1' },
  h264: { nvenc: 'nvenc_h264', qsv: 'qsv_h264', vt: 'vt_h264', vce: 'vce_h264', mf: 'mf_h264' },
};
const HARDWARE_10BIT = {
  h265: { nvenc: 'nvenc_h265_10bit', qsv: 'qsv_h265_10bit', vt: 'vt_h265_10bit', vce: 'vce_h265_10bit' },
  av1: { nvenc: 'nvenc_av1_10bit', qsv: 'qsv_av1_10bit' },
  h264: {},
};
/** Order tried by `hw: "auto"`. */
const HW_ORDER = ['nvenc', 'qsv', 'vt', 'vce', 'mf'];
const HW_DECODERS = { nvenc: 'nvdec', qsv: 'qsv', vt: 'videotoolbox' };
const DEFAULT_PRESET = { x265: 'slow', x265_10bit: 'slow', svt_av1: '4', svt_av1_10bit: '4', x264: 'slow', x264_10bit: 'slow' };
const FORMATS = { mp4: 'av_mp4', mkv: 'av_mkv', webm: 'av_webm' };
export const CONTENT_TYPES = { mp4: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm' };
/** Bits per pixel per frame below which a picture starts to fall apart, by codec. */
const MIN_BPP = { h265: 0.035, av1: 0.03, h264: 0.055 };
const LADDER = [1920, 1280, 960, 854, 640, 480, 426, 320, 240, 160];

/** "380k", "1.5m", "250000" or "0.38MB" as a number of bytes. */
export function parseSize(text) {
  const m = /^\s*([0-9]*\.?[0-9]+)\s*(b|k|kb|m|mb|g|gb)?\s*$/i.exec(String(text));
  if (!m) throw new Error(`Not a size: "${text}". Examples: 380k, 1.5m, 250000`);
  const unit = (m[2] || 'b').toLowerCase()[0];
  const scale = { b: 1, k: 1000, m: 1_000_000, g: 1_000_000_000 }[unit];
  const bytes = Math.floor(Number(m[1]) * scale);
  if (!Number.isFinite(bytes) || bytes <= 0) throw new Error(`Not a size: "${text}"`);
  return bytes;
}

/** Fills in defaults and checks the settings. Throws an Error that says what to change. */
export function normalizeSettings(input = {}) {
  const unknown = Object.keys(input).filter((k) => !(k in DEFAULTS));
  if (unknown.length) throw new Error(`Unknown setting${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}`);
  const s = { ...DEFAULTS, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) };
  if (!(s.codec in SOFTWARE)) throw new Error(`codec must be h265, av1 or h264, not "${s.codec}"`);
  if (!(s.container in FORMATS)) throw new Error(`container must be mp4, mkv or webm, not "${s.container}"`);
  if (s.container === 'webm' && s.codec !== 'av1') throw new Error('A webm file holds AV1 here; use --container mp4 or mkv for H.265 and H.264');
  if (!['none', 'aac', 'opus'].includes(s.audio)) throw new Error(`audio must be none, aac or opus, not "${s.audio}"`);
  if (s.container === 'webm' && s.audio === 'aac') throw new Error('A webm file cannot hold AAC audio; use --audio opus or --audio none');
  if (s.hw !== 'off' && s.hw !== 'auto' && !HW_ORDER.includes(s.hw)) throw new Error(`hw must be off, auto, ${HW_ORDER.join(', ')}, not "${s.hw}"`);
  if (typeof s.targetBytes === 'string') s.targetBytes = parseSize(s.targetBytes);
  for (const key of ['targetBytes', 'fps', 'audioKbps', 'attempts']) {
    if (!(Number.isFinite(s[key]) && s[key] > 0)) throw new Error(`${key} must be a number above zero`);
  }
  for (const key of ['quality', 'maxWidth', 'maxHeight', 'start', 'duration']) {
    if (s[key] !== null && !(Number.isFinite(s[key]) && s[key] >= 0)) throw new Error(`${key} must be a number`);
  }
  if (s.crop !== 'auto' && s.crop !== 'none' && !/^\d+:\d+:\d+:\d+$/.test(s.crop)) throw new Error('crop must be auto, none or top:bottom:left:right');
  s.attempts = Math.min(8, Math.floor(s.attempts));
  return s;
}

/**
 * The encoders named in `HandBrakeCLI --help`. Hardware encoders are only listed
 * by builds and machines that can use them.
 */
export function parseEncoders(helpText) {
  const lines = helpText.split(/\r?\n/);
  const start = lines.findIndex((l) => /--encoder <string>/.test(l));
  if (start < 0) return [];
  const out = [];
  for (const line of lines.slice(start + 1)) {
    const m = /^\s{20,}([A-Za-z0-9_]+)\s*$/.exec(line);
    if (!m) break;
    out.push(m[1]);
  }
  return out;
}

/** HandBrake 1.7 renamed --two-pass to --multi-pass. */
export function multiPassFlag(helpText) {
  if (/--multi-pass\b/.test(helpText)) return '--multi-pass';
  if (/--two-pass\b/.test(helpText)) return '--two-pass';
  return null;
}

/**
 * Chooses the video encoder. With hw "off" the software encoder is used, which
 * gives the smallest file for a given quality. "auto" takes the first hardware
 * encoder this HandBrake offers for the codec and falls back to software.
 */
export function pickEncoder(settings, available) {
  const { codec, hw, tenBit } = settings;
  const software = (tenBit ? SOFTWARE_10BIT : SOFTWARE)[codec];
  const table = (tenBit ? HARDWARE_10BIT : HARDWARE)[codec];
  const has = (name) => !!name && available.includes(name);
  if (hw !== 'off') {
    const wanted = hw === 'auto' ? HW_ORDER : [hw];
    for (const kind of wanted) {
      if (has(table[kind])) return { encoder: table[kind], hardware: kind, decoder: HW_DECODERS[kind] ?? null };
    }
    if (hw !== 'auto') {
      throw new Error(`This HandBrake has no ${hw} encoder for ${codec}${tenBit ? ' 10-bit' : ''}. It offers: ${available.join(', ') || 'none'}`);
    }
  }
  if (!has(software)) throw new Error(`This HandBrake cannot encode ${codec}${tenBit ? ' 10-bit' : ''} (no ${software} encoder). It offers: ${available.join(', ') || 'none'}`);
  return { encoder: software, hardware: null, decoder: null };
}

/**
 * Video bitrate (kbit/s) that makes a file of `targetBytes` for `seconds` of
 * video, after the audio track and the container's own bytes are set aside.
 */
export function planBitrate({ targetBytes, seconds, audioKbps = 0 }) {
  if (!(seconds > 0)) throw new Error('The video has no duration');
  // Container overhead: a fixed part (headers, track boxes) plus a small share per frame.
  const overhead = 3500 + targetBytes * 0.015;
  const total = ((targetBytes - overhead) * 8) / seconds / 1000;
  const video = Math.floor(total - audioKbps);
  return { totalKbps: total, videoKbps: video, feasible: video >= 12 };
}

/**
 * Largest picture the bitrate can carry without falling apart: steps down a
 * ladder of sizes until there are enough bits per pixel. Never larger than the
 * source or than the caps the user gave.
 */
export function planGeometry({ sourceWidth, sourceHeight, videoKbps, fps, codec, maxWidth = null, maxHeight = null }) {
  const capW = Math.min(sourceWidth, maxWidth ?? Infinity);
  const capH = Math.min(sourceHeight, maxHeight ?? Infinity);
  const fit = (longEdge) => {
    const scale = Math.min(1, longEdge / Math.max(sourceWidth, sourceHeight), capW / sourceWidth, capH / sourceHeight);
    const even = (n) => Math.max(2, Math.round(n / 2) * 2);
    return { width: even(sourceWidth * scale), height: even(sourceHeight * scale) };
  };
  if (videoKbps === null) return fit(Infinity);
  const need = MIN_BPP[codec] ?? 0.04;
  let pick = fit(LADDER[LADDER.length - 1]);
  for (const edge of [Infinity, ...LADDER]) {
    const g = fit(edge);
    if ((videoKbps * 1000) / (g.width * g.height * fps) >= need) { pick = g; break; }
  }
  return pick;
}

/** Arguments for one HandBrakeCLI run. `plan` carries what was decided for this attempt. */
export function buildArgs({ input, output, settings, plan }) {
  const s = settings;
  const args = ['-i', input, '-o', output, '-f', FORMATS[s.container], '--no-markers'];
  if (s.container === 'mp4') args.push('--optimize');
  args.push('-e', plan.encoder);
  const preset = s.preset ?? DEFAULT_PRESET[plan.encoder];
  if (preset) args.push('--encoder-preset', String(preset));
  if (s.quality !== null) {
    args.push('-q', String(s.quality));
  } else {
    args.push('-b', String(plan.videoKbps));
    // Hardware encoders do one pass.
    if (s.multiPass && !plan.hardware && plan.multiPassFlag) args.push(plan.multiPassFlag, '--turbo');
  }
  if (plan.decoder) args.push('--enable-hw-decoding', plan.decoder);
  args.push('-r', String(plan.fps), '--pfr');
  args.push('--maxWidth', String(plan.width), '--maxHeight', String(plan.height), '--non-anamorphic', '--modulus', '2');
  if (s.crop === 'none') args.push('--crop-mode', 'none');
  else if (s.crop !== 'auto') args.push('--crop-mode', 'custom', '--crop', s.crop);
  if (s.audio === 'none') {
    args.push('-a', 'none');
  } else {
    args.push('-a', '1', '-E', s.audio === 'opus' ? 'opus' : 'av_aac', '-B', String(s.audioKbps), '--mixdown', 'mono');
  }
  if (s.start !== null) args.push('--start-at', `seconds:${s.start}`);
  if (s.duration !== null) args.push('--stop-at', `seconds:${s.duration}`);
  return args;
}

/** New bitrate after an attempt that came out at `gotBytes`, or null when the result is good. */
export function nextBitrate({ videoKbps, gotBytes, targetBytes, raisedBefore = false }) {
  if (gotBytes > targetBytes) return Math.max(8, Math.floor(videoKbps * (targetBytes / gotBytes) * 0.96));
  // Well under the target: spend the spare bytes on quality, once.
  if (gotBytes < targetBytes * 0.88 && !raisedBefore) return Math.floor(videoKbps * Math.min(1.3, (targetBytes / gotBytes) * 0.97));
  return null;
}

/** Duration, size and frame rate from `HandBrakeCLI --scan --json`. */
export function parseScan(stdout) {
  const at = stdout.indexOf('JSON Title Set:');
  if (at < 0) throw new Error('HandBrake could not read this file as a video');
  const text = stdout.slice(at + 'JSON Title Set:'.length);
  // The JSON object runs to its matching closing brace.
  let depth = 0;
  let end = -1;
  let inString = false;
  for (let i = text.indexOf('{'); i < text.length; i++) {
    const c = text[i];
    if (inString) { if (c === '\\') i++; else if (c === '"') inString = false; continue; }
    if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { end = i; break; }
  }
  if (end < 0) throw new Error('HandBrake gave an incomplete scan result');
  const title = JSON.parse(text.slice(text.indexOf('{'), end + 1)).TitleList?.[0];
  if (!title) throw new Error('HandBrake found no video in this file');
  const d = title.Duration ?? {};
  const seconds = d.Ticks ? d.Ticks / 90000 : (d.Hours ?? 0) * 3600 + (d.Minutes ?? 0) * 60 + (d.Seconds ?? 0);
  const rate = title.FrameRate?.Den ? title.FrameRate.Num / title.FrameRate.Den : 30;
  return {
    seconds,
    width: title.Geometry?.Width ?? 0,
    height: title.Geometry?.Height ?? 0,
    fps: rate,
    audioTracks: title.AudioList?.length ?? 0,
    videoCodec: title.VideoCodec ?? null,
  };
}

// ---- running HandBrakeCLI ----

/** Runs a program without a shell and returns what it printed. */
export function run(bin, args, { onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      if (onProgress) {
        const m = /Encoding: task (\d+) of (\d+), ([0-9.]+) %/.exec(text.split('\r').pop() ?? '');
        if (m) { onProgress({ task: Number(m[1]), tasks: Number(m[2]), percent: Number(m[3]) }); return; }
      }
      stdout += text;
    });
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-20_000); });
    child.on('error', (err) => {
      reject(err.code === 'ENOENT'
        ? new Error(`HandBrakeCLI was not found (${bin}). Install it (see tools/video-resizer/README.md) or set HANDBRAKE_CLI to its path.`)
        : err);
    });
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`HandBrakeCLI stopped with code ${code}.\n${stderr.split('\n').filter(Boolean).slice(-6).join('\n')}`));
    });
  });
}

export async function probe(bin) {
  const { stdout, stderr } = await run(bin, ['--help']);
  const help = stdout || stderr;
  const version = (await run(bin, ['--version'])).stdout.trim().split('\n').pop() ?? '';
  return { version, encoders: parseEncoders(help), multiPassFlag: multiPassFlag(help) };
}

export async function scan(bin, input) {
  const { stdout } = await run(bin, ['--scan', '--json', '-t', '1', '-i', input]);
  return parseScan(stdout);
}

/**
 * Resizes one video. Returns what was done; `fits` says whether the result is
 * within the size target.
 */
export async function resizeVideo({ bin, input, output, settings: raw, tools, log = () => {}, onProgress }) {
  const settings = normalizeSettings(raw);
  const info = await scan(bin, input);
  if (!(info.width > 0 && info.height > 0)) throw new Error('HandBrake found no video in this file');
  const chosen = pickEncoder(settings, tools.encoders);
  const seconds = Math.max(0.1, settings.duration ?? info.seconds - (settings.start ?? 0));
  const fps = Math.min(settings.fps, info.fps || settings.fps);
  const audioKbps = settings.audio === 'none' || info.audioTracks === 0 ? 0 : settings.audioKbps;
  const effective = audioKbps === 0 ? { ...settings, audio: 'none' } : settings;

  const base = { ...chosen, fps, multiPassFlag: tools.multiPassFlag };
  const tries = [];
  if (settings.quality !== null) {
    const g = planGeometry({ sourceWidth: info.width, sourceHeight: info.height, videoKbps: null, fps, codec: settings.codec, maxWidth: settings.maxWidth ?? 640, maxHeight: settings.maxHeight ?? 640 });
    const plan = { ...base, ...g, videoKbps: null };
    await run(bin, buildArgs({ input, output, settings: effective, plan }), { onProgress });
    const bytes = (await stat(output)).size;
    tries.push({ quality: settings.quality, ...g, bytes });
    return { input, output, source: info, encoder: chosen.encoder, hardware: chosen.hardware, tries, bytes, fits: bytes <= settings.targetBytes, target: settings.targetBytes, ...g, fps, seconds };
  }

  const budget = planBitrate({ targetBytes: settings.targetBytes, seconds, audioKbps });
  if (!budget.feasible) {
    throw new Error(`${Math.round(seconds)} seconds is too long for ${settings.targetBytes} bytes${audioKbps ? ' with sound' : ''}. Trim it (--start, --duration), drop the sound (--audio none) or raise --target-size.`);
  }
  let videoKbps = budget.videoKbps;
  let raised = false;
  let best = null;
  // The picture size is chosen once, from the first bitrate; later attempts only adjust the bitrate.
  const g = planGeometry({ sourceWidth: info.width, sourceHeight: info.height, videoKbps, fps, codec: settings.codec, maxWidth: settings.maxWidth, maxHeight: settings.maxHeight });
  for (let attempt = 1; attempt <= settings.attempts; attempt++) {
    const plan = { ...base, ...g, videoKbps };
    log(`Attempt ${attempt}: ${g.width}x${g.height}, ${fps} fps, ${videoKbps} kbit/s video, ${chosen.encoder}`);
    const target = attempt === 1 || !best ? output : `${output}.try${attempt}`;
    await run(bin, buildArgs({ input, output: target, settings: effective, plan }), { onProgress });
    const bytes = (await stat(target)).size;
    tries.push({ videoKbps, ...g, bytes });
    const fits = bytes <= settings.targetBytes;
    // Keep the largest result that fits; failing that, the smallest one.
    const better = !best || (fits && (!best.fits || bytes > best.bytes)) || (!fits && !best.fits && bytes < best.bytes);
    if (better) {
      if (target !== output) await rename(target, output);
      best = { bytes, fits, videoKbps, ...g };
    } else if (target !== output) {
      await rm(target, { force: true });
    }
    const next = nextBitrate({ videoKbps, gotBytes: bytes, targetBytes: settings.targetBytes, raisedBefore: raised });
    if (next === null || next === videoKbps) break;
    if (next > videoKbps) raised = true;
    videoKbps = next;
  }
  return { input, output, source: info, encoder: chosen.encoder, hardware: chosen.hardware, tries, bytes: best.bytes, fits: best.fits, target: settings.targetBytes, width: best.width, height: best.height, fps, seconds };
}
