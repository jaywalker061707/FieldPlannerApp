import type { BaseRecord } from "./types";

/**
 * Newest edit wins, the same rule the old app used. Ties keep what's
 * there, so applying the same change twice changes nothing.
 */
export function incomingWins(
  incoming: Pick<BaseRecord, "updatedAt">,
  existing: Pick<BaseRecord, "updatedAt"> | undefined | null,
): boolean {
  if (!existing) return true;
  return (Number(incoming.updatedAt) || 0) > (Number(existing.updatedAt) || 0);
}

/** Merges two lists of records by id, newest edit winning. */
export function mergeLists<T extends BaseRecord>(a: T[], b: T[]): T[] {
  const map = new Map<string, T>();
  for (const r of a) map.set(r.id, r);
  for (const r of b) {
    if (incomingWins(r, map.get(r.id))) map.set(r.id, r);
  }
  return [...map.values()];
}
