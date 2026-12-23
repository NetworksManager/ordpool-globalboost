import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArgs, multiPassFlag, nextBitrate, normalizeSettings, parseEncoders, parseScan, parseSize,
  pickEncoder, planBitrate, planGeometry, INSCRIBE_LIMIT,
} from '../lib/handbrake.mjs';

const HELP_17 = `
   -e, --encoder <string>  Select video encoder:
                               svt_av1
                               svt_av1_10bit
                               x264
                               x265
                               x265_10bit
                               nvenc_h265
                               qsv_av1
       --encoder-preset <string>
   --multi-pass            Use multi-pass mode
`;
const HELP_16 = `
   -e, --encoder <string>  Select video encoder:
                               x264
                               x265
       --encoder-preset <string>
   -2, --two-pass          Use two-pass mode
`;

test('sizes', () => {
  assert.equal(parseSize('380k'), 380_000);
  assert.equal(parseSize('1.5m'), 1_500_000);
  assert.equal(parseSize('250000'), 250_000);
  assert.equal(parseSize('0.38 MB'), 380_000);
  assert.throws(() => parseSize('big'), /Not a size/);
  assert.throws(() => parseSize('0'), /Not a size/);
});

test('settings: defaults aim at the inscribe limit with H.265, software encoding, no sound', () => {
  const s = normalizeSettings();
  assert.equal(s.targetBytes, INSCRIBE_LIMIT);
  assert.equal(s.codec, 'h265');
  assert.equal(s.hw, 'off');
  assert.equal(s.audio, 'none');
  assert.equal(normalizeSettings({ targetBytes: '200k' }).targetBytes, 200_000);
});

test('settings: mistakes are named', () => {
  assert.throws(() => normalizeSettings({ codec: 'vp9' }), /codec must be/);
  assert.throws(() => normalizeSettings({ container: 'webm' }), /webm file holds AV1/);
  assert.throws(() => normalizeSettings({ container: 'webm', codec: 'av1', audio: 'aac' }), /cannot hold AAC/);
  assert.throws(() => normalizeSettings({ hw: 'cuda' }), /hw must be/);
  assert.throws(() => normalizeSettings({ bitrate: 5 }), /Unknown setting: bitrate/);
  assert.throws(() => normalizeSettings({ crop: '1:2' }), /crop must be/);
});

test('encoders are read from the help text of both HandBrake generations', () => {
  assert.deepEqual(parseEncoders(HELP_17), ['svt_av1', 'svt_av1_10bit', 'x264', 'x265', 'x265_10bit', 'nvenc_h265', 'qsv_av1']);
  assert.deepEqual(parseEncoders(HELP_16), ['x264', 'x265']);
  assert.equal(multiPassFlag(HELP_17), '--multi-pass');
  assert.equal(multiPassFlag(HELP_16), '--two-pass');
  assert.equal(multiPassFlag(''), null);
});

test('encoder choice: software unless hardware is asked for and offered', () => {
  const available = parseEncoders(HELP_17);
  const s = (o) => normalizeSettings(o);
  assert.deepEqual(pickEncoder(s({}), available), { encoder: 'x265', hardware: null, decoder: null });
  assert.deepEqual(pickEncoder(s({ hw: 'auto' }), available), { encoder: 'nvenc_h265', hardware: 'nvenc', decoder: 'nvdec' });
  assert.deepEqual(pickEncoder(s({ hw: 'auto', codec: 'av1' }), available), { encoder: 'qsv_av1', hardware: 'qsv', decoder: 'qsv' });
  // auto falls back to software when there is no hardware encoder for the codec
  assert.equal(pickEncoder(s({ hw: 'auto', codec: 'h264' }), available).encoder, 'x264');
  assert.equal(pickEncoder(s({ tenBit: true }), available).encoder, 'x265_10bit');
  assert.throws(() => pickEncoder(s({ hw: 'vt' }), available), /no vt encoder for h265/);
  assert.throws(() => pickEncoder(s({ codec: 'av1' }), ['x264']), /cannot encode av1/);
});

test('bitrate plan leaves room for sound and the container', () => {
  const silent = planBitrate({ targetBytes: 380_000, seconds: 8 });
  assert.ok(silent.videoKbps > 350 && silent.videoKbps < 380, String(silent.videoKbps));
  const withSound = planBitrate({ targetBytes: 380_000, seconds: 8, audioKbps: 24 });
  assert.equal(withSound.videoKbps, silent.videoKbps - 24);
  // The planned streams never add up to more than the target.
  assert.ok((silent.videoKbps * 1000 * 8) / 8 < 380_000);
  assert.equal(planBitrate({ targetBytes: 380_000, seconds: 600, audioKbps: 24 }).feasible, false);
  assert.throws(() => planBitrate({ targetBytes: 380_000, seconds: 0 }), /no duration/);
});

test('picture size follows the bitrate, keeps the shape and never grows', () => {
  const src = { sourceWidth: 1920, sourceHeight: 1080, fps: 24, codec: 'h265' };
  const rich = planGeometry({ ...src, videoKbps: 4000 });
  assert.deepEqual(rich, { width: 1920, height: 1080 });
  const lean = planGeometry({ ...src, videoKbps: 370 });
  assert.deepEqual(lean, { width: 854, height: 480 });
  const starved = planGeometry({ ...src, videoKbps: 20 });
  assert.deepEqual(starved, { width: 160, height: 90 });
  // caps and small sources
  assert.deepEqual(planGeometry({ ...src, videoKbps: 4000, maxWidth: 640 }), { width: 640, height: 360 });
  assert.deepEqual(planGeometry({ sourceWidth: 320, sourceHeight: 240, fps: 24, codec: 'h265', videoKbps: 4000 }), { width: 320, height: 240 });
  // portrait video keeps its shape, with even numbers
  const portrait = planGeometry({ sourceWidth: 1080, sourceHeight: 1920, fps: 24, codec: 'av1', videoKbps: 370 });
  assert.ok(portrait.height > portrait.width && portrait.width % 2 === 0 && portrait.height % 2 === 0);
  assert.ok(Math.abs(portrait.width / portrait.height - 1080 / 1920) < 0.01);
});

test('HandBrakeCLI arguments', () => {
  const settings = normalizeSettings({});
  const plan = { encoder: 'x265', hardware: null, decoder: null, fps: 24, width: 854, height: 480, videoKbps: 370, multiPassFlag: '--multi-pass' };
  const args = buildArgs({ input: 'in file.mov', output: 'out.mp4', settings, plan });
  assert.deepEqual(args, [
    '-i', 'in file.mov', '-o', 'out.mp4', '-f', 'av_mp4', '--no-markers', '--optimize',
    '-e', 'x265', '--encoder-preset', 'slow', '-b', '370', '--multi-pass', '--turbo',
    '-r', '24', '--pfr', '--maxWidth', '854', '--maxHeight', '480', '--non-anamorphic', '--modulus', '2',
    '-a', 'none',
  ]);
  // hardware: one pass, hardware decoding; sound; trim; older HandBrake flag
  const hw = buildArgs({
    input: 'a.mp4', output: 'b.mkv',
    settings: normalizeSettings({ container: 'mkv', audio: 'opus', start: 2, duration: 5, crop: 'none' }),
    plan: { ...plan, encoder: 'nvenc_h265', hardware: 'nvenc', decoder: 'nvdec' },
  });
  assert.ok(!hw.includes('--multi-pass') && !hw.includes('--optimize'));
  assert.deepEqual(hw.slice(hw.indexOf('--enable-hw-decoding'), hw.indexOf('--enable-hw-decoding') + 2), ['--enable-hw-decoding', 'nvdec']);
  assert.deepEqual(hw.slice(-12), ['-a', '1', '-E', 'opus', '-B', '24', '--mixdown', 'mono', '--start-at', 'seconds:2', '--stop-at', 'seconds:5']);
  assert.ok(hw.join(' ').includes('--crop-mode none'));
  const old = buildArgs({ input: 'a', output: 'b', settings, plan: { ...plan, multiPassFlag: '--two-pass' } });
  assert.ok(old.includes('--two-pass'));
  const quality = buildArgs({ input: 'a', output: 'b', settings: normalizeSettings({ quality: 28 }), plan: { ...plan, videoKbps: null } });
  assert.ok(quality.join(' ').includes('-q 28') && !quality.includes('-b'));
});

test('retry: lower the bitrate when over, spend spare bytes once, stop when close', () => {
  assert.ok(nextBitrate({ videoKbps: 400, gotBytes: 440_000, targetBytes: 380_000 }) < 400 * (380 / 440));
  assert.equal(nextBitrate({ videoKbps: 400, gotBytes: 370_000, targetBytes: 380_000 }), null);
  const up = nextBitrate({ videoKbps: 200, gotBytes: 250_000, targetBytes: 380_000 });
  assert.ok(up > 200 && up <= 260);
  assert.equal(nextBitrate({ videoKbps: 200, gotBytes: 250_000, targetBytes: 380_000, raisedBefore: true }), null);
});

test('scan result', () => {
  const out = `Version: {\n  "Name": "HandBrake"\n}\nProgress: {\n  "State": "SCANNING"\n}\nJSON Title Set: {\n  "MainFeature": 1,\n  "TitleList": [ { "Name": "a } b", "Duration": {"Hours":0,"Minutes":0,"Seconds":8,"Ticks":720000},\n  "Geometry": {"Height":720,"Width":1280}, "FrameRate": {"Den":900000,"Num":27000000}, "AudioList": [ {} ], "VideoCodec": "h264" } ]\n}\n`;
  assert.deepEqual(parseScan(out), { seconds: 8, width: 1280, height: 720, fps: 30, audioTracks: 1, videoCodec: 'h264' });
  assert.throws(() => parseScan('nothing here'), /could not read/);
  assert.throws(() => parseScan('JSON Title Set: { "TitleList": [] }'), /no video/);
});
