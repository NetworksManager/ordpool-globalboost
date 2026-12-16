import type { RecommendedFees } from '../lib/api';
import { feeColor } from '../lib/fees';
import { feeRate } from '../lib/format';

export function FeeCards({ fees }: { fees: RecommendedFees | undefined }) {
  const items: [string, number | undefined][] = [
    ['No priority', fees?.economyFee],
    ['Low priority', fees?.hourFee],
    ['Medium priority', fees?.halfHourFee],
    ['High priority', fees?.fastestFee],
  ];
  return (
    <div className="fee-cards">
      {items.map(([label, v]) => (
        <div key={label} className="fee-card" style={{ ['--c' as string]: feeColor(v ?? 1) }}>
          <div className="label">{label}</div>
          <div className="value">{v === undefined ? '–' : feeRate(v)}</div>
          <div className="unit">boost/vB</div>
        </div>
      ))}
    </div>
  );
}
