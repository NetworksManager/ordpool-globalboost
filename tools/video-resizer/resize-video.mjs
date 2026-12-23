#!/usr/bin/env node
/**
 * Shrinks videos so they can be inscribed, using HandBrakeCLI on this computer.
 *
 *   node tools/video-resizer/resize-video.mjs clip.mov
 *   node tools/video-resizer/resize-video.mjs clip.mov --codec av1 --target-size 380k
 *   node tools/video-resizer/resize-video.mjs *.mp4 --out-dir ready --hw auto
 *
 * See tools/video-resizer/README.md for every option.
 */
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { CONTENT_TYPES, DEFAULTS, INSCRIBE_LIMIT, normalizeSettings, parseSize, probe, resizeVideo } from './lib/handbrake.mjs';

const HELP = `Video resizer for GlobalBoost inscriptions (uses HandBrakeCLI, runs locally)

Usage: resize-video <video> [more videos] [options]

Size and quality
  --target-size <size>   Size to aim for: 380k, 1.5m, 250000 (default ${INSCRIBE_LIMIT} bytes,
                         the limit of Ordpool's inscribe tool)
  --quality <number>     Constant quality instead of a size target (lower is better
                         and larger; try 28 for H.265, 35 for AV1)
  --codec <name>         h265 (default), av1 or h264
  --max-width <px>       Width ceiling  (default: chosen from the bitrate)
  --max-height <px>      Height ceiling (default: chosen from the bitrate)
  --fps <number>         Frame rate ceiling (default ${DEFAULTS.fps})
  --ten-bit              10-bit video
  --preset <name>        Encoder preset, such as slow, medium or 6
  --no-multi-pass        One encoding pass instead of two
  --attempts <n>         Re-encodes allowed to get under the size (default ${DEFAULTS.attempts})

Sound, trim, container
  --audio <kind>         none (default), aac or opus
  --audio-kbps <n>       Sound bitrate (default ${DEFAULTS.audioKbps})
  --start <seconds>      Start this far in
  --duration <seconds>   Keep only this long
  --crop <mode>          auto (default), none or top:bottom:left:right
  --container <name>     mp4 (default), mkv or webm

Hardware
  --hw <mode>            off (default), auto, nvenc, qsv, vt, vce or mf

Files
  -o, --output <file>    Output file (one input only)
  --out-dir <folder>     Folder for the results (default: next to each input)
  --config <file>        JSON file with any of the settings above
  --dry-run              Show the HandBrakeCLI settings without encoding
  --json                 Print the result as JSON
  -h, --help             This text

HandBrakeCLI is found on the PATH, or at the path in HANDBRAKE_CLI.`;

const FLAGS = {
  '--target-size': ['targetBytes', parseSize],
  '--quality': ['quality', Number],
  '--codec': ['codec', String],
  '--max-width': ['maxWidth', Number],
  '--max-height': ['maxHeight', Number],
  '--fps': ['fps', Number],
  '--preset': ['preset', String],
  '--attempts': ['attempts', Number],
  '--audio': ['audio', String],
  '--audio-kbps': ['audioKbps', Number],
  '--start': ['start', Number],
  '--duration': ['duration', Number],
  '--crop': ['crop', String],
  '--container': ['container', String],
  '--hw': ['hw', String],
};

function parseArgs(argv) {
  const out = { inputs: [], settings: {}, output: null, outDir: null, config: null, dryRun: false, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '-h' || a === '--help') out.help = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--json') out.json = true;
    else if (a === '--ten-bit') out.settings.tenBit = true;
    else if (a === '--no-multi-pass') out.settings.multiPass = false;
    else if (a === '-o' || a === '--output') out.output = value();
    else if (a === '--out-dir') out.outDir = value();
    else if (a === '--config') out.config = value();
    else if (a in FLAGS) {
      const [key, convert] = FLAGS[a];
      const v = convert(value());
      if (typeof v === 'number' && Number.isNaN(v)) throw new Error(`${a} needs a number`);
      out.settings[key] = v;
    } else if (a.startsWith('-')) throw new Error(`Unknown option ${a}. Run with --help to see the options.`);
    else out.inputs.push(a);
  }
  return out;
}

function outputFor(input, opts, container) {
  if (opts.output) return opts.output;
  const dir = opts.outDir ?? path.dirname(input);
  return path.join(dir, `${path.basename(input, path.extname(input))}.inscribe.${container}`);
}

const kb = (n) => `${(n / 1000).toFixed(1)} kB`;

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || opts.inputs.length === 0) {
    console.log(HELP);
    process.exit(opts.help ? 0 : 1);
  }
  if (opts.output && opts.inputs.length > 1) throw new Error('--output works with one video. Use --out-dir for several.');
  const fromFile = opts.config ? JSON.parse(await readFile(opts.config, 'utf8')) : {};
  // The command line wins over the config file.
  const settings = normalizeSettings({ ...fromFile, ...opts.settings });
  for (const input of opts.inputs) if (!existsSync(input)) throw new Error(`No such file: ${input}`);
  if (opts.outDir) await mkdir(opts.outDir, { recursive: true });

  const bin = process.env.HANDBRAKE_CLI || 'HandBrakeCLI';
  const tools = await probe(bin);
  const say = opts.json ? () => {} : (text) => console.error(text);
  say(`${tools.version}; video encoders: ${tools.encoders.join(', ')}`);

  if (opts.dryRun) {
    console.log(JSON.stringify({ handbrake: tools.version, settings, outputs: opts.inputs.map((i) => outputFor(i, opts, settings.container)) }, null, 2));
    return;
  }

  const results = [];
  let failed = 0;
  for (const input of opts.inputs) {
    const output = outputFor(input, opts, settings.container);
    if (path.resolve(output) === path.resolve(input)) throw new Error(`The output would overwrite ${input}. Choose another --output or --out-dir.`);
    say(`\n${input}`);
    try {
      const r = await resizeVideo({
        bin, input, output, settings, tools,
        log: say,
        onProgress: opts.json || !process.stderr.isTTY ? undefined : (p) => process.stderr.write(`\r  pass ${p.task}/${p.tasks}  ${p.percent.toFixed(0)} %   `),
      });
      if (!opts.json && process.stderr.isTTY) process.stderr.write('\r                          \r');
      results.push({ ...r, contentType: CONTENT_TYPES[settings.container] });
      say(`  ${r.output}`);
      say(`  ${kb(r.bytes)} (${r.width}x${r.height}, ${r.fps} fps, ${r.seconds.toFixed(1)} s, ${r.encoder})`);
      if (!r.fits) {
        failed++;
        say(`  Still over the ${kb(r.target)} target. Shorten it (--duration), lower --fps or --max-width, or raise --target-size.`);
      } else if (settings.quality === null || r.bytes <= INSCRIBE_LIMIT) {
        say(`  Ready to inscribe as ${CONTENT_TYPES[settings.container]}.`);
      }
    } catch (err) {
      failed++;
      results.push({ input, error: err.message });
      say(`  ${err.message}`);
    }
  }
  if (opts.json) console.log(JSON.stringify(results, null, 2));
  process.exit(failed ? 2 : 0);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
