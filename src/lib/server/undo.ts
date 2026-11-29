import { db } from "@/lib/db";
import type { BaseRecord, Collection } from "@/lib/shared/types";
import { applyChanges, getRecord } from "./records";

/**
 * Puts a record back the way it was before Copilot's latest change to it.
 * If Copilot created it, it's hidden (marked deleted) instead. The undo
 * itself is Jay's change, so it's in the history too.
 */
export async function undoLastAgentChange(collection: Collection, id: string): Promise<{ ok: boolean; error?: string }> {
  const [entry] = await db()`
    select id, before from record_history
    where collection = ${collection} and record_id = ${id} and actor = 'copilot' and undone_at is null
    order by id desc limit 1
  `;
  if (!entry) return { ok: false, error: "There's no Copilot change to undo here." };
  const current = await getRecord(collection, id);
  const updatedAt = Math.max(Date.now(), (current?.updatedAt ?? 0) + 1);
  const restored: BaseRecord = entry.before
    ? { ...(entry.before as BaseRecord), updatedAt, by: "jay" }
    : { ...(current as BaseRecord), deleted: true, updatedAt, by: "jay" };
  await applyChanges([{ collection, record: restored }], "jay");
  await db()`update record_history set undone_at = now() where id = ${entry.id}`;
  return { ok: true };
}
