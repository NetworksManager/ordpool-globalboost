export const COIN = 100_000_000;

/** Amount in BSTY with up to 8 decimals, trailing zeros trimmed (but at least 2 decimals for readability). */
/** Formats an amount in boosts (1 BSTY = 100,000,000 boosts) as BSTY. */
export function bsty(boosts: number | null | undefined, opts: { decimals?: number } = {}): string {
  if (boosts === null || boosts === undefined) return '–';
  const negative = boosts < 0;
  const abs = Math.abs(boosts);
  const whole = Math.floor(abs / COIN);
  let frac = String(abs % COIN).padStart(8, '0');
  if (opts.decimals !== undefined) frac = frac.slice(0, opts.decimals);
  else frac = frac.replace(/0+$/, '').padEnd(2, '0');
  const w = whole.toLocaleString('en-US');
  return `${negative ? '-' : ''}${w}${frac ? '.' + frac : ''}`;
}

export const num = (n: number | null | undefined, digits = 0) =>
  n === null || n === undefined ? '–' : n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

export function compact(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  const units = ['', 'K', 'M', 'G', 'T', 'P', 'E'];
  let i = 0;
  let v = Math.abs(n);
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${n < 0 ? '-' : ''}${v.toFixed(v >= 100 || i === 0 ? 0 : digits)}${units[i]}`;
}

export function hashrate(hps: number | null | undefined): string {
  if (hps === null || hps === undefined) return '–';
  const units = ['H/s', 'kH/s', 'MH/s', 'GH/s', 'TH/s', 'PH/s', 'EH/s'];
  let i = 0;
  let v = hps;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v.toFixed(v >= 100 ? 0 : 2)} ${units[i]}`;
}

export function difficulty(d: number | null | undefined): string {
  if (d === null || d === undefined) return '–';
  if (d < 0.001) return d.toExponential(3);
  if (d < 1000) return d.toFixed(3);
  return compact(d, 2);
}

export function bytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return '–';
  if (n < 1000) return `${n} B`;
  if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e4 ? 2 : 1)} kB`;
  if (n < 1e9) return `${(n / 1e6).toFixed(2)} MB`;
  return `${(n / 1e9).toFixed(2)} GB`;
}

export function vbytes(n: number): string {
  if (n < 1000) return `${n} vB`;
  if (n < 1e6) return `${(n / 1e3).toFixed(1)} kvB`;
  return `${(n / 1e6).toFixed(2)} MvB`;
}

export function feeRate(r: number | null | undefined): string {
  if (r === null || r === undefined || !Number.isFinite(r)) return '–';
  if (r < 10) return r.toFixed(r < 1 ? 3 : 2).replace(/\.?0+$/, '') || '0';
  return Math.round(r).toLocaleString('en-US');
}

export function timeAgo(unix: number | null | undefined, now = Date.now() / 1000): string {
  if (!unix) return '–';
  const s = Math.max(0, Math.round(now - unix));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min ago`;
  const d = Math.floor(s / 86400);
  if (d < 60) return `${d} day${d === 1 ? '' : 's'} ago`;
  const months = Math.floor(d / 30.4);
  if (months < 24) return `${months} months ago`;
  return `${Math.floor(d / 365)} years ago`;
}

export function dateTime(unix: number | null | undefined): string {
  if (!unix) return '–';
  return new Date(unix * 1000).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function duration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '–';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m} min`;
}

/** "abcdef…123456" */
export function short(s: string | null | undefined, head = 8, tail = 8): string {
  if (!s) return '';
  if (s.length <= head + tail + 1) return s;
  return `${s.slice(0, head)}…${s.slice(-tail)}`;
}

export function addressTypeName(type: string | null | undefined): string {
  switch (type) {
    case 'pubkeyhash': return 'P2PKH';
    case 'scripthash': return 'P2SH';
    case 'witness_v0_keyhash': return 'P2WPKH';
    case 'witness_v0_scripthash': return 'P2WSH';
    case 'witness_v1_taproot': return 'P2TR';
    case 'pubkey': return 'P2PK';
    case 'nulldata': return 'Data output';
    case 'multisig': return 'Multisig';
    case 'nonstandard': return 'Non-standard';
    case 'witness_unknown': return 'SegWit v2+';
    default: return type ?? '';
  }
}
