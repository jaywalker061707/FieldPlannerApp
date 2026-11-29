import { db } from "@/lib/db";
import { isCollection, type BaseRecord, type Collection } from "@/lib/shared/types";

export type Change = { collection: Collection; record: BaseRecord };
export type Actor = "jay" | "copilot";

/** Records sent per pull. A device keeps pulling until "more" is false. */
export const PULL_PAGE = 2000;
/** Largest single push accepted (a bulk add of a few hundred stops fits easily). */
export const MAX_PUSH = 1000;

/** Checks the shape of one incoming change; returns a reason, or null if it's fine. */
export function changeProblem(c: unknown): string | null {
  if (!c || typeof c !== "object") return "not an object";
  const { collection, record } = c as { collection?: unknown; record?: unknown };
  if (!isCollection(collection)) return "unknown collection";
  if (!record || typeof record !== "object") return "missing record";
  const r = record as Partial<BaseRecord>;
  if (typeof r.id !== "string" || !r.id || r.id.length > 100) return "bad id";
  if (typeof r.updatedAt !== "number" || !Number.isFinite(r.updatedAt)) return "bad updatedAt";
  if (JSON.stringify(record).length > 200_000) return "record too large";
  return null;
}

/**
 * Saves changes, newest edit winning. A change older than what's stored
 * is ignored (the device gets the newer one back on its next pull). Every
 * saved change is written to record_history with its previous value.
 * Returns how many were saved.
 */
export async function applyChanges(changes: Change[], actor: Actor): Promise<number> {
  if (!changes.length) return 0;
  const sql = db();
  const queries = changes.map(({ collection, record }) => {
    const data = JSON.stringify(record);
    return sql`
      with old as (
        select data from records where collection = ${collection} and id = ${record.id}
      ), up as (
        insert into records (collection, id, data, updated_at, deleted, updated_by)
        values (${collection}, ${record.id}, ${data}::jsonb, ${record.updatedAt}, ${!!record.deleted}, ${actor})
        on conflict (collection, id) do update set
          data = excluded.data,
          updated_at = excluded.updated_at,
          deleted = excluded.deleted,
          updated_by = excluded.updated_by,
          seq = nextval('record_seq'),
          changed_at = now()
        where records.updated_at < excluded.updated_at
        returning data
      )
      insert into record_history (collection, record_id, before, after, actor)
      select ${collection}, ${record.id}, (select data from old), up.data, ${actor} from up
      returning id
    `;
  });
  const results = await sql.transaction(queries);
  return results.filter((rows) => (rows as unknown[]).length > 0).length;
}

export type PulledRecord = { collection: Collection; record: BaseRecord; seq: number };

/**
 * Seconds a change counts as "fresh". Two saves landing at the same moment
 * can commit out of order, so the cursor never moves past a fresh change:
 * it gets sent again on the next pull (harmless, since applying a change
 * twice changes nothing) instead of ever being skipped.
 */
export const SETTLE_SECONDS = 10;

export async function changesSince(cursor: number): Promise<{ changes: PulledRecord[]; cursor: number; more: boolean }> {
  const rows = await db()`
    select collection, data, seq,
      changed_at < now() - make_interval(secs => ${SETTLE_SECONDS}) as settled
    from records
    where seq > ${cursor}
    order by seq
    limit ${PULL_PAGE + 1}
  `;
  const more = rows.length > PULL_PAGE;
  const page = more ? rows.slice(0, PULL_PAGE) : rows;
  const changes = page.map((r) => ({
    collection: r.collection as Collection,
    record: r.data as BaseRecord,
    seq: Number(r.seq),
  }));
  let next = cursor;
  for (const r of page) {
    if (!r.settled) break;
    next = Number(r.seq);
  }
  // A full page of settled rows always moves forward, so paging can't stall.
  return { changes, cursor: next, more: more && next > cursor };
}

export async function getRecord(collection: Collection, id: string): Promise<BaseRecord | null> {
  const [row] = await db()`select data from records where collection = ${collection} and id = ${id}`;
  return row ? (row.data as BaseRecord) : null;
}

export async function listRecords(collection: Collection): Promise<BaseRecord[]> {
  const rows = await db()`
    select data from records where collection = ${collection} and not deleted
  `;
  return rows.map((r) => r.data as BaseRecord);
}
