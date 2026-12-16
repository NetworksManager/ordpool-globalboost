import { Link } from 'react-router-dom';
import { useLive } from '../lib/live';
import { blockGradient } from '../lib/fees';
import { feeRate, vbytes, bytes, bsty, duration } from '../lib/format';
import { TimeAgo } from './ui';

/**
 * Projected mempool blocks (left, colored by fee rate) and the latest mined
 * blocks (right), in the style of mempool.space.
 */
export function BlockStrip() {
  const { blocks, mempool } = useLive();
  const projected = (mempool?.projectedBlocks ?? []).slice(0, 4).reverse();
  return (
    <div className="strip-wrap">
      <div className="strip" aria-label="Mempool and recent blocks">
        {projected.length === 0 && (
          <div className="cube-wrap">
            <div className="cube" style={{ background: blockGradient([]), opacity: 0.55 }}>
              <div className="fee">empty</div>
              <div className="meta">mempool</div>
            </div>
            <span className="cube-label pending">next block</span>
          </div>
        )}
        {projected.map((b) => (
          <Link to="/mempool" key={`m${b.index}`} className="cube-wrap" title="Projected block from the mempool">
            <div className="cube" style={{ background: blockGradient(b.feeRange) }}>
              <div className="fee">~{feeRate(b.medianFee)} boost/vB</div>
              <div className="range">{feeRate(b.feeRange[0])} - {feeRate(b.feeRange[b.feeRange.length - 1])} boost/vB</div>
              <div className="amount">{bsty(b.totalFees)}</div>
              <div className="meta">{b.txCount.toLocaleString()} txs · {vbytes(b.vsize)}</div>
            </div>
            <span className="cube-label pending">{b.index === 0 ? 'in ~10 min' : `in ~${duration((b.index + 1) * 600)}`}</span>
          </Link>
        ))}
        <div className="strip-divider" aria-hidden="true" />
        {blocks.slice(0, 8).map((b) => (
          <Link to={`/block/${b.height}`} key={b.hash} className="cube-wrap">
            <div className="cube mined">
              <div className="fee">~{b.feeRange ? feeRate(b.feeRange.median) : '0'} boost/vB</div>
              <div className="range">{b.feeRange ? `${feeRate(b.feeRange.min)} - ${feeRate(b.feeRange.max)} boost/vB` : 'no fees'}</div>
              <div className="amount">{bytes(b.size)}</div>
              <div className="meta">{b.txCount.toLocaleString()} txs</div>
              {b.inscriptionCount > 0 && <span className="ins">◈ {b.inscriptionCount}</span>}
            </div>
            <span className="cube-label">{b.height.toLocaleString()}</span>
            <span className="cube-time"><TimeAgo time={b.time} /></span>
          </Link>
        ))}
      </div>
    </div>
  );
}
