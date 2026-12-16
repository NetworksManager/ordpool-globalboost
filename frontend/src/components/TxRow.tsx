import { Link } from 'react-router-dom';
import { TX_FLAG, type TxSummary, type IoSummary } from '../lib/api';
import { addressTypeName } from '../lib/format';
import { Amount, AddressLink, FeeRate, Hash, Badge, TimeAgo } from './ui';

export function TxBadges({ flags, inscriptions = 0 }: { flags: number; inscriptions?: number }) {
  return (
    <>
      {(flags & TX_FLAG.INSCRIPTION) !== 0 && <Badge tone="red">◈ {inscriptions > 1 ? `${inscriptions} inscriptions` : 'inscription'}</Badge>}
      {(flags & TX_FLAG.RUNESTONE) !== 0 && <Badge tone="purple">runestone</Badge>}
      {(flags & TX_FLAG.TAPROOT) !== 0 && <Badge tone="navy">taproot</Badge>}
      {(flags & TX_FLAG.SEGWIT) !== 0 && (flags & TX_FLAG.TAPROOT) === 0 && <Badge>segwit</Badge>}
      {(flags & TX_FLAG.OP_RETURN) !== 0 && (flags & TX_FLAG.RUNESTONE) === 0 && <Badge>OP_RETURN</Badge>}
      {(flags & TX_FLAG.RBF) !== 0 && <Badge tone="amber">RBF</Badge>}
    </>
  );
}

function Io({ io, highlight, isInput }: { io: IoSummary; highlight?: string; isInput: boolean }) {
  return (
    <div className={`io-item ${highlight && io.address === highlight ? 'highlight' : ''}`}>
      <div className="line">
        <span className="addr">
          {io.type === 'nulldata' ? <span className="dim">OP_RETURN</span> : <AddressLink address={io.address} />}
        </span>
        <span className="val"><Amount boosts={io.value} unit={false} /></span>
      </div>
      <div className="line tiny dim">
        <span>{addressTypeName(io.type)}</span>
        {isInput && io.txid && <Link to={`/tx/${io.txid}`} className="dim">from {io.txid.slice(0, 8)}…:{io.vout}</Link>}
        {io.inscriptions && io.inscriptions.length > 0 && (
          <span className="row" style={{ gap: 4 }}>
            {io.inscriptions.slice(0, 3).map((i) => (
              <Link key={i.id} to={`/inscription/${i.id}`} className="badge red">◈ #{i.number}</Link>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}

/** Compact transaction view: inputs → outputs, fee, badges. */
export function TxRow({ tx, highlight }: { tx: TxSummary; highlight?: string }) {
  return (
    <div className="tx-row">
      <div className="tx-row-head">
        <Hash value={tx.txid} to={`/tx/${tx.txid}`} />
        <TxBadges flags={tx.flags} inscriptions={tx.inscriptionsCreated.length} />
        <span className="spacer" />
        {tx.delta !== undefined && <Amount boosts={tx.delta} signed />}
      </div>
      <div className="io">
        <div className="io-col">
          {tx.isCoinbase ? (
            <div className="io-item"><div className="line"><span className="addr">Coinbase (new coins)</span></div></div>
          ) : (
            tx.inputs.map((i, k) => <Io key={k} io={i} highlight={highlight} isInput />)
          )}
          {tx.inputCount > tx.inputs.length && !tx.isCoinbase && <span className="io-more">+ {tx.inputCount - tx.inputs.length} more inputs</span>}
        </div>
        <div className="io-arrow" aria-hidden="true">➜</div>
        <div className="io-col">
          {tx.outputs.map((o, k) => <Io key={k} io={o} highlight={highlight} isInput={false} />)}
          {tx.outputCount > tx.outputs.length && <span className="io-more">+ {tx.outputCount - tx.outputs.length} more outputs</span>}
        </div>
      </div>
      <div className="row small muted">
        {!tx.isCoinbase && <FeeRate rate={tx.feeRate} />}
        {!tx.isCoinbase && <span>fee <Amount boosts={tx.fee} /></span>}
        <span className="spacer" />
        {tx.blockHeight !== null && (
          <span>
            block <Link to={`/block/${tx.blockHeight}`}>{tx.blockHeight.toLocaleString()}</Link> · <TimeAgo time={tx.blockTime} />
          </span>
        )}
        <span><Amount boosts={tx.totalOut} /></span>
      </div>
    </div>
  );
}
