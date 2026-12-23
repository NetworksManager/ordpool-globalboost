/**
 * Keeps marketplace listings in step with the chain. A listing is only good
 * while the output it offers is unspent, so after every block (and every
 * reorg) the listings are checked against the indexed outputs.
 */
import { query, type Db, pool } from '../db/index.js';
import { log } from '../lib/log.js';

export async function syncListings(db: Db = pool): Promise<{ closed: number; reopened: number }> {
  // Spent outputs: sold when the spending transaction paid the seller at least the price, otherwise moved by the owner.
  const closed = await query<{ id: string }>(
    `UPDATE market_listings l
        SET status = CASE WHEN EXISTS (
                       SELECT 1 FROM outputs p WHERE p.txid = o.spent_txid AND p.address = l.payout AND p.value >= l.price
                     ) THEN 'sold' ELSE 'moved' END,
            closed_txid = o.spent_txid, closed_height = o.spent_height, updated_at = now()
       FROM outputs o
      WHERE l.status = 'active' AND o.txid = l.txid AND o.vout = l.vout AND o.spent_txid IS NOT NULL
      RETURNING l.id`,
    [],
    db,
  );
  // The output itself is gone: the transaction that made it was reorganised away.
  const orphaned = await query<{ id: string }>(
    `UPDATE market_listings l SET status = 'moved', updated_at = now()
      WHERE l.status = 'active' AND NOT EXISTS (SELECT 1 FROM outputs o WHERE o.txid = l.txid AND o.vout = l.vout)
      RETURNING l.id`,
    [],
    db,
  );
  // After a reorg the spend may be gone again: the offer is valid once more.
  const reopened = await query<{ id: string }>(
    `UPDATE market_listings l SET status = 'active', closed_txid = NULL, closed_height = NULL, updated_at = now()
       FROM outputs o
      WHERE l.status IN ('sold', 'moved') AND l.closed_txid IS NOT NULL
        AND o.txid = l.txid AND o.vout = l.vout AND o.spent_txid IS NULL
        AND NOT EXISTS (SELECT 1 FROM market_listings x WHERE x.txid = l.txid AND x.vout = l.vout AND x.status = 'active')
      RETURNING l.id`,
    [],
    db,
  );
  const out = { closed: closed.length + orphaned.length, reopened: reopened.length };
  if (out.closed || out.reopened) log.info(out, 'marketplace listings updated');
  return out;
}
