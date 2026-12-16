import { Link } from 'react-router-dom';
import { BlockStrip } from '../components/BlockStrip';
import { FeeCards } from '../components/FeeCards';
import { FeeHistogram } from '../components/Charts';
import { Card, Stat, Hash, Amount, FeeRate, TimeAgo, Loading } from '../components/ui';
import { useLive } from '../lib/live';
import { useTitle } from '../lib/hooks';
import { feeColor } from '../lib/fees';
import { bsty, feeRate, num, vbytes } from '../lib/format';

export function Mempool() {
  useTitle('Mempool');
  const { mempool, recent } = useLive();
  if (!mempool) return <Card><Loading lines={6} /></Card>;
  return (
    <>
      <div className="page-head"><div className="title"><span className="eyebrow">Live</span><h1>Mempool</h1></div></div>
      <BlockStrip />
      <div className="grid grid-4">
        <Stat label="Unconfirmed txs" value={num(mempool.count)} />
        <Stat label="Size" value={vbytes(mempool.vsize)} sub={`${mempool.projectedBlocks.length} block${mempool.projectedBlocks.length === 1 ? '' : 's'} worth`} />
        <Stat label="Total fees" value={<>{bsty(mempool.totalFees)} <span className="dim small">BSTY</span></>} />
        <Stat label="Minimum fee" value={`${feeRate(mempool.minFeeRate)} boost/vB`} sub="to enter the mempool" />
      </div>
      <div className="grid grid-2">
        <Card title="Recommended fees"><FeeCards fees={mempool.recommended} /></Card>
        <Card title="Projected blocks">
          {mempool.projectedBlocks.length === 0 ? <div className="center-msg">Nothing waiting.</div> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Block</th><th className="r">Txs</th><th className="r">Size</th><th className="r">Median</th><th className="r">Range</th></tr></thead>
                <tbody>
                  {mempool.projectedBlocks.map((b) => (
                    <tr key={b.index}>
                      <td><span className="fee-dot" style={{ background: feeColor(b.medianFee), display: 'inline-block', marginRight: 8 }} />{b.index === 0 ? 'Next' : `+${b.index}`}</td>
                      <td className="r">{num(b.txCount)}</td>
                      <td className="r">{vbytes(b.vsize)}</td>
                      <td className="r">{feeRate(b.medianFee)}</td>
                      <td className="r muted">{feeRate(b.feeRange[0])} - {feeRate(b.feeRange[b.feeRange.length - 1])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
      <Card title="Waiting transactions by fee rate"><FeeHistogram histogram={mempool.histogram} /></Card>
      <Card title="Latest transactions">
        {recent.length === 0 ? <div className="center-msg">The mempool is empty.</div> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Transaction</th><th>Seen</th><th className="r">Value</th><th className="r">Size</th><th className="r">Fee rate</th></tr></thead>
              <tbody>
                {recent.map((t) => (
                  <tr key={t.txid}>
                    <td><Hash value={t.txid} to={`/tx/${t.txid}`} shorten={10} copy={false} /> {t.inscriptions > 0 && <Link to={`/tx/${t.txid}`} className="badge red">◈ {t.inscriptions}</Link>}</td>
                    <td className="muted"><TimeAgo time={t.time} /></td>
                    <td className="r"><Amount boosts={t.value} /></td>
                    <td className="r">{vbytes(t.vsize)}</td>
                    <td className="r"><FeeRate rate={t.effectiveFeeRate} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
