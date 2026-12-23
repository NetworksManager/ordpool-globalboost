/**
 * Builds the command for the local video resizer (tools/video-resizer, which
 * drives HandBrake CLI). A browser cannot run HandBrake, so the inscribe page
 * shows the command to run on the user's own computer instead.
 */
export interface VideoCommandOptions {
  codec: 'h265' | 'av1' | 'h264';
  /** Size target in bytes. */
  targetBytes: number;
  fps: number;
  audio: 'none' | 'aac' | 'opus';
  hw: 'off' | 'auto';
  /** Keep only this many seconds, or null for the whole video. */
  duration: number | null;
}

export const DEFAULT_VIDEO_OPTIONS: VideoCommandOptions = { codec: 'h265', targetBytes: 380_000, fps: 24, audio: 'none', hw: 'off', duration: null };

/** Quotes a file name for sh, zsh, bash and PowerShell alike where possible. */
export function quoteArg(text: string): string {
  if (/^[A-Za-z0-9_./:-]+$/.test(text)) return text;
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

export function sizeArg(bytes: number): string {
  return bytes % 1000 === 0 ? `${bytes / 1000}k` : String(bytes);
}

export function videoCommand(fileName: string, o: VideoCommandOptions): string {
  const d = DEFAULT_VIDEO_OPTIONS;
  const parts = ['node', 'tools/video-resizer/resize-video.mjs', quoteArg(fileName || 'video.mp4')];
  if (o.codec !== d.codec) parts.push('--codec', o.codec);
  parts.push('--target-size', sizeArg(o.targetBytes));
  if (o.fps !== d.fps) parts.push('--fps', String(o.fps));
  if (o.audio !== d.audio) parts.push('--audio', o.audio);
  if (o.hw !== d.hw) parts.push('--hw', o.hw);
  if (o.duration !== null && o.duration > 0) parts.push('--duration', String(o.duration));
  return parts.join(' ');
}
