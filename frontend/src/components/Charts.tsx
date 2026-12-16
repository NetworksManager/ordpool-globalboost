import { useEffect, useMemo, useRef, useState } from 'react';
import { feeColor } from '../lib/fees';
import { feeRate, vbytes } from '../lib/format';

/** Small dependency-free line chart for [unixTime, value] series. */
export function LineChart({ data, format, height = 220 }: { data: [number, number | null][]; format: (v: number) => string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    if (!box.current) return;
    // Draw in real pixels so axis text is never stretched.
    const ro = new ResizeObserver((entries) => setWidth(Math.max(280, Math.round(entries[0].contentRect.width))));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const pts = useMemo(() => data.filter((d): d is [number, number] => d[1] !== null && Number.isFinite(d[1])), [data]);
  if (pts.length < 2) return <div className="center-msg" ref={box}>Not enough data yet.</div>;
  const W = width;
  const H = height;
  const pad = { l: 76, r: 12, t: 12, b: 26 };
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  let y0 = Math.min(...ys);
  let y1 = Math.max(...ys);
  if (y0 === y1) {
    y0 = y0 * 0.9;
    y1 = y1 * 1.1 || 1;
  }
  y0 = Math.min(0, y0) === 0 && y0 > 0 && y0 / y1 < 0.4 ? 0 : y0;
  const sx = (x: number) => pad.l + ((x - x0) / (x1 - x0 || 1)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (1 - (y - y0) / (y1 - y0 || 1)) * (H - pad.t - pad.b);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join('');
  const area = `${line}L${sx(x1)},${H - pad.b}L${sx(x0)},${H - pad.b}Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => y0 + (y1 - y0) * t);
  const dateTicks = [0, 0.5, 1].map((t) => x0 + (x1 - x0) * t);
  const h = hover !== null ? pts[hover] : null;

  return (
    <div style={{ position: 'relative' }} ref={box}>
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        style={{ height }}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = ((e.clientX - r.left) / r.width) * W;
          let best = 0;
          for (let i = 1; i < pts.length; i++) if (Math.abs(sx(pts[i][0]) - x) < Math.abs(sx(pts[best][0]) - x)) best = i;
          setHover(best);
        }}
      >
        <defs>
          <linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="rgba(224,4,28,0.35)" />
            <stop offset="100%" stopColor="rgba(224,4,28,0)" />
          </linearGradient>
        </defs>
        {ticks.map((t, i) => (
          <g key={i}>
            <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} />
            <text className="axis" x={pad.l - 6} y={sy(t) + 4} textAnchor="end">{format(t)}</text>
          </g>
        ))}
        {dateTicks.map((t, i) => (
          <text key={i} className="axis" x={sx(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}>
            {new Date(t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' })}
          </text>
        ))}
        <path className="area" d={area} />
        <path className="line" d={line} vectorEffect="non-scaling-stroke" />
        {h && <circle cx={sx(h[0])} cy={sy(h[1])} r={4} fill="#fff" stroke="var(--red)" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      </svg>
      {h && (
        <div className="small" style={{ position: 'absolute', top: 4, right: 8, background: 'rgba(6,13,32,0.9)', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 8px' }}>
          {new Date(h[0] * 1000).toLocaleDateString()} · <strong>{format(h[1])}</strong>
        </div>
      )}
    </div>
  );
}

/** Mempool by fee rate: horizontal bars, one per fee level, colored like the blocks. */
export function FeeHistogram({ histogram }: { histogram: [number, number][] }) {
  if (!histogram.length) return <div className="center-msg">The mempool is empty.</div>;
  const max = Math.max(...histogram.map((h) => h[1]));
  return (
    <div className="bars">
      {histogram.map(([rate, size]) => (
        <div className="bar-row" key={rate}>
          <span className="muted">{rate === 0 ? '< 1' : `≥ ${feeRate(rate)}`} boost/vB</span>
          <div className="bar" style={{ width: `${Math.max(2, (size / max) * 100)}%`, background: feeColor(rate || 0.5) }} />
          <span className="right mono small">{vbytes(size)}</span>
        </div>
      ))}
    </div>
  );
}
