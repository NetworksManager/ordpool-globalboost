/**
 * Derived inscription fields kept in the database:
 * - decoded metadata, title, date, categories, locations, tags and the news flag
 *   (computed when an inscription is indexed, and backfilled for older rows)
 * - ord's curse and inscription number, so people can look up "-611" the way
 *   ord-globalboost numbers it (assigned in inscription order after each batch)
 */
import type pg from 'pg';
import { pool } from '../db/index.js';
import { log } from '../lib/log.js';
import { deriveMetadata, DERIVED_VERSION, jubileeHeight, ordCurse, type DerivedMetadata } from '../lib/derived.js';
import type { ChainName } from '../lib/chain.js';

type Db = pg.Pool | pg.PoolClient;

/** Column values for the derived metadata fields, in the order of DERIVED_COLUMNS. */
export const DERIVED_COLUMNS = ['meta_json', 'meta_error', 'title', 'event_date', 'categories', 'locations', 'tags', 'is_news', 'derived_version'] as const;

export function derivedValues(d: DerivedMetadata): unknown[] {
  return [
    d.json === null ? null : JSON.stringify(d.json), d.error, d.title, d.date, d.categories, d.locations, d.tags, d.isNews, DERIVED_VERSION,
  ];
}

/** Recomputes the derived metadata of rows written before this version of the explorer. Returns the number updated. */
export async function backfillDerived(db: Db = pool, batchSize = 500): Promise<number> {
  let total = 0;
  let after = -1;
  for (;;) {
    const rows = (
      await db.query<{ id: string; number: number; metadata: Buffer | null; metaprotocol: string | null; content_type: string | null }>(
        `SELECT id, number, metadata, metaprotocol, content_type FROM inscriptions
          WHERE derived_version < $1 AND number > $2 ORDER BY number LIMIT $3`,
        [DERIVED_VERSION, after, batchSize],
      )
    ).rows;
    if (rows.length === 0) break;
    const cols: unknown[][] = DERIVED_COLUMNS.map(() => []);
    for (const r of rows) {
      const vals = derivedValues(deriveMetadata(r.metadata, r.metaprotocol, r.content_type));
      vals.forEach((v, i) => cols[i].push(v));
    }
    // text[] columns go through JSON because unnest() cannot take an array of arrays of different lengths.
    await db.query(
      `UPDATE inscriptions i SET
          meta_json = u.meta_json::jsonb, meta_error = u.meta_error, title = u.title, event_date = u.event_date::date,
          categories = ARRAY(SELECT jsonb_array_elements_text(u.categories::jsonb)),
          locations = ARRAY(SELECT jsonb_array_elements_text(u.locations::jsonb)),
          tags = ARRAY(SELECT jsonb_array_elements_text(u.tags::jsonb)),
          is_news = u.is_news, derived_version = u.derived_version
         FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::bool[], $10::int[])
              AS u(id, meta_json, meta_error, title, event_date, categories, locations, tags, is_news, derived_version)
        WHERE i.id = u.id`,
      [
        rows.map((r) => r.id), cols[0], cols[1], cols[2], cols[3],
        cols[4].map((v) => JSON.stringify(v)), cols[5].map((v) => JSON.stringify(v)), cols[6].map((v) => JSON.stringify(v)),
        cols[7], cols[8],
      ],
    );
    total += rows.length;
    after = rows[rows.length - 1].number;
  }
  return total;
}

interface PendingRow {
  id: string;
  number: number;
  genesis_txid: string;
  genesis_height: number;
  input_index: number;
  flags: string[];
  metadata_bytes: number;
  parent_count: number;
  has_pointer: boolean;
}

/**
 * Gives every inscription without one its ord curse and ord number, in
 * inscription order. Before the jubilee, cursed inscriptions count down from -1
 * and the others count up from 0, as in ord. Returns the number assigned.
 */
export async function assignOrdNumbers(db: Db, chain: ChainName, batchSize = 2000): Promise<number> {
  const jubilee = jubileeHeight(chain);
  let total = 0;
  for (;;) {
    const rows = (
      await db.query<PendingRow>(
        `SELECT id, number, genesis_txid, genesis_height, input_index, flags,
                COALESCE(octet_length(metadata), 0) AS metadata_bytes, cardinality(parents) AS parent_count,
                pointer IS NOT NULL AS has_pointer
           FROM inscriptions WHERE ord_number IS NULL ORDER BY number LIMIT $1`,
        [batchSize],
      )
    ).rows;
    if (rows.length === 0) break;

    // Inscriptions already on the boost each candidate lands on: those that sat at offset 0 of the
    // output its first input spends. Only first-envelope, first-input inscriptions without a pointer
    // can be blessed reinscriptions; every other case is cursed earlier in ord's order.
    const candidates = rows.filter((r) => r.input_index === 0 && r.id.endsWith('i0') && !r.has_pointer);
    const onBoost = new Map<string, { id: string; number: number; curse: string | null }[]>();
    if (candidates.length) {
      const res = await db.query<{ new_id: string; old_id: string; old_number: number; old_curse: string | null }>(
        `SELECT n.id AS new_id, old.id AS old_id, old.number AS old_number, old.curse AS old_curse
           FROM unnest($1::text[], $2::text[], $3::int[]) AS n(id, txid, number)
           JOIN outputs o ON o.spent_txid = n.txid AND o.spent_vin = 0
           JOIN inscription_transfers t ON t.txid = o.txid AND t.vout = o.vout AND t."offset" = 0
           JOIN inscriptions old ON old.id = t.inscription_id AND old.number < n.number
          GROUP BY n.id, old.id, old.number, old.curse`,
        [candidates.map((r) => r.id), candidates.map((r) => r.genesis_txid), candidates.map((r) => r.number)],
      );
      for (const r of res.rows) {
        const list = onBoost.get(r.new_id) ?? [];
        list.push({ id: r.old_id, number: r.old_number, curse: r.old_curse });
        onBoost.set(r.new_id, list);
      }
    }

    const counters = (
      await db.query<{ blessed: string | null; cursed: string | null }>(
        `SELECT max(ord_number) FILTER (WHERE ord_number >= 0) AS blessed, min(ord_number) FILTER (WHERE ord_number < 0) AS cursed
           FROM inscriptions WHERE ord_number IS NOT NULL`,
      )
    ).rows[0];
    let nextBlessed = counters.blessed === null ? 0 : Number(counters.blessed) + 1;
    let nextCursed = counters.cursed === null ? -1 : Number(counters.cursed) - 1;

    const curses = new Map<string, string | null>();
    const ids: string[] = [];
    const curseCol: (string | null)[] = [];
    const reinsCol: boolean[] = [];
    const numCol: number[] = [];
    for (const r of rows) {
      const existing = (onBoost.get(r.id) ?? []).sort((a, b) => a.number - b.number);
      // The first inscription on that boost may have been assigned earlier in this same loop.
      const initial = existing[0];
      const initialCurse = initial ? (curses.has(initial.id) ? curses.get(initial.id)! : initial.curse) : null;
      const curse = ordCurse({
        flags: r.flags ?? [],
        metadataBytes: Number(r.metadata_bytes),
        parentCount: Number(r.parent_count),
        inputIndex: r.input_index,
        envelopeIndex: Number(r.id.slice(r.id.lastIndexOf('i') + 1)),
        hasPointer: r.has_pointer,
        existingOnBoost: existing.length,
        initialCursed: initialCurse !== null,
      });
      curses.set(r.id, curse);
      const negative = curse !== null && r.genesis_height < jubilee;
      ids.push(r.id);
      curseCol.push(curse);
      reinsCol.push(existing.length > 0);
      numCol.push(negative ? nextCursed-- : nextBlessed++);
    }
    await db.query(
      `UPDATE inscriptions i SET curse = u.curse, reinscription = u.reinscription, ord_number = u.ord_number
         FROM unnest($1::text[], $2::text[], $3::bool[], $4::int8[]) AS u(id, curse, reinscription, ord_number)
        WHERE i.id = u.id`,
      [ids, curseCol, reinsCol, numCol],
    );
    total += rows.length;
    if (rows.length < batchSize) break;
  }
  return total;
}

/** Runs both backfills at indexer start (each batch commits on its own). */
export async function backfillAll(chain: ChainName): Promise<void> {
  const started = Date.now();
  const derived = await backfillDerived(pool);
  const numbered = await assignOrdNumbers(pool, chain, 5000);
  if (derived || numbered) log.info({ derived, numbered, ms: Date.now() - started }, 'derived inscription fields backfilled');
}
