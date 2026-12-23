# Video resizer (HandBrake CLI)

Shrinks a video until it fits in an inscription. It drives
[HandBrake](https://handbrake.fr)'s command line tool, `HandBrakeCLI`, on your own
computer. Nothing is uploaded: the explorer never sees the video until you inscribe
the result.

Ordpool's inscribe tool accepts content up to **380,000 bytes**, so that is the
default target. A different target is one option away.

```bash
node tools/video-resizer/resize-video.mjs clip.mov
#  clip.inscribe.mp4
#  354.4 kB (854x480, 24 fps, 8.0 s, x265)
#  Ready to inscribe as video/mp4.
```

Then open `/inscribe`, choose **Image or file**, and pick the `.inscribe.mp4` file.

## Install HandBrake CLI

The resizer needs Node.js 20 or newer (already required by this repository) and
`HandBrakeCLI` 1.6 or newer. It has no npm dependencies.

| System | Command |
| --- | --- |
| Ubuntu, Debian | `sudo apt install handbrake-cli` |
| Fedora | `sudo dnf install HandBrake-cli` (RPM Fusion) |
| macOS | `brew install handbrake` |
| Windows | `winget install HandBrake.HandBrake.CLI`, or download "Command Line Version" from handbrake.fr |
| Any Linux | `flatpak install fr.handbrake.ghb` then run `flatpak run --command=HandBrakeCLI fr.handbrake.ghb` |

Check it with `HandBrakeCLI --version`. If it is not on the `PATH`, point the
resizer at it:

```bash
HANDBRAKE_CLI="/Applications/HandBrakeCLI" node tools/video-resizer/resize-video.mjs clip.mov
```

Distribution packages can be older than the release on handbrake.fr. AV1 needs
HandBrake 1.6 or newer.

## How it chooses the settings

With a size target (the default) the resizer:

1. Reads the video's length, size and frame rate with `HandBrakeCLI --scan`.
2. Works out the video bitrate that fills the target, after setting aside the
   sound track and the container's own bytes.
3. Picks the largest picture that bitrate can carry without breaking up (it steps
   down from the source through 1280, 960, 854, 640, 480 and smaller), keeping
   the shape. It never enlarges a video.
4. Encodes in two passes, checks the size, and adjusts the bitrate and encodes
   again if the file is over the target or leaves a lot of it unused (up to four
   tries).

A long video at 380 kB is a small, soft video. For a sharp result keep clips
short: 5 to 15 seconds is realistic at this size. Use `--start` and `--duration`
to cut the part you want.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `--target-size <size>` | `380k` | Size to aim for: `380k`, `1.5m`, `250000`. |
| `--quality <n>` | off | Constant quality instead of a size target. Lower is better and larger. Try 28 for H.265, 35 for AV1, 24 for H.264. |
| `--codec <name>` | `h265` | `h265`, `av1` or `h264`. See "Which codec". |
| `--max-width`, `--max-height` | from the bitrate | Picture size ceilings in pixels. |
| `--fps <n>` | `24` | Frame rate ceiling. A lower source rate is kept. |
| `--ten-bit` | off | 10-bit video: smoother gradients, plays in fewer places. |
| `--preset <name>` | `slow` (x265, x264), `4` (SVT-AV1) | Encoder preset. Slower presets make smaller files. |
| `--no-multi-pass` | two passes | One pass: faster, less exact. |
| `--attempts <n>` | `4` | Re-encodes allowed to get under the target. |
| `--audio <kind>` | `none` | `none`, `aac` or `opus`. Sound is mixed down to mono. |
| `--audio-kbps <n>` | `24` | Sound bitrate. |
| `--start <s>`, `--duration <s>` | whole video | Trim. |
| `--crop <mode>` | `auto` | `auto` removes black bars, `none`, or `top:bottom:left:right`. |
| `--container <name>` | `mp4` | `mp4`, `mkv` or `webm` (webm holds AV1 with Opus). |
| `--hw <mode>` | `off` | `off`, `auto`, `nvenc`, `qsv`, `vt`, `vce`, `mf`. See "Hardware acceleration". |
| `-o <file>` | `<name>.inscribe.<ext>` | Output file, for one input. |
| `--out-dir <folder>` | next to the input | Output folder, for one or many inputs. |
| `--config <file>` | none | JSON file with settings (see below). The command line wins. |
| `--dry-run` | | Show the settings and output names without encoding. |
| `--json` | | Print the results as JSON (for scripts). |

Several videos can be given at once: `resize-video.mjs *.mp4 --out-dir ready`.
The exit code is 0 when every result fits, 2 when one does not or fails.

### Config file

Copy `video-resizer.config.example.json`, change it, and pass it with `--config`:

```json
{ "codec": "av1", "targetBytes": "380k", "fps": 24, "audio": "none", "hw": "auto", "container": "mp4" }
```

The keys are the option names in camelCase: `codec`, `targetBytes`, `quality`,
`maxWidth`, `maxHeight`, `fps`, `tenBit`, `preset`, `multiPass`, `attempts`,
`audio`, `audioKbps`, `start`, `duration`, `crop`, `container`, `hw`.

## Which codec

| Codec | Size for the same quality | Plays in |
| --- | --- | --- |
| H.265 (HEVC), the default | Small | Safari, and Chrome and Edge on devices with HEVC support. Not in every Firefox. |
| AV1 | Smallest | Current Chrome, Edge and Firefox; Safari on recent Apple devices. Slow to encode. |
| H.264 | About twice H.265 | Everywhere. |

An inscription cannot be changed later. If the video has to play for everyone,
use `--codec h264` and a shorter clip. If size matters most, use H.265 or AV1.
The MP4 files are written for streaming (the index is at the front) and H.265
uses the `hvc1` tag, which Apple players need.

## Hardware acceleration

`--hw off` (the default) uses the software encoders: x265, SVT-AV1 and x264. They
are slower and make the smallest file for a given quality, which is what an
inscription pays for.

`--hw auto` uses the first hardware encoder your HandBrake offers for the chosen
codec, with hardware decoding where there is one, and falls back to software when
there is none. A specific one can be named:

| Value | Hardware |
| --- | --- |
| `nvenc` | NVIDIA |
| `qsv` | Intel Quick Sync |
| `vt` | Apple VideoToolbox |
| `vce` | AMD |
| `mf` | Windows Media Foundation (ARM) |

Hardware encoders work in one pass and hold a bitrate less exactly, so the
resizer may need more tries, and the picture is a little worse at the same size.
The encoders your HandBrake offers are printed at the start of every run.

## Checks

```bash
cd tools/video-resizer && npm test
```

The tests cover the settings, the bitrate and picture-size plan, the encoder
choice, the `HandBrakeCLI` arguments and the scan parser. They do not need
HandBrake installed.
