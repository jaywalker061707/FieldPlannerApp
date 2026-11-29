import { sortByRoute, isEvent, nextOrd } from "@/lib/shared/order";
import type { Action, Customer, Day, Db, Note, Settings, Stop } from "@/lib/shared/types";

export const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);

export const live = <T extends { deleted?: boolean }>(list: T[]) => list.filter((r) => !r.deleted);

export function customers(db: Db): Customer[] {
  return live(db.customers);
}
export function custById(db: Db, id?: string | null): Customer | undefined {
  return id ? db.customers.find((c) => c.id === id && !c.deleted) : undefined;
}
export function custByName(db: Db, name?: string): Customer | undefined {
  const n = String(name ?? "").trim().toLowerCase();
  return n ? live(db.customers).find((c) => c.name.trim().toLowerCase() === n) : undefined;
}
export function stopsOn(db: Db, date: string): Stop[] {
  return live(db.stops)
    .filter((s) => s.date === date)
    .sort((a, b) => ((a.time || "99") < (b.time || "99") ? -1 : 1));
}
export function dayBizs(db: Db, date: string): Stop[] {
  return sortByRoute(live(db.stops).filter((s) => s.date === date && !isEvent(s)));
}
export function nextOrdOn(db: Db, date: string) {
  return nextOrd(dayBizs(db, date));
}
export function stopAddr(db: Db, s: Stop): string {
  const c = custById(db, s.customerId);
  return s.address || c?.address || "";
}
export function dayRecord(db: Db, date: string): Day | undefined {
  return db.days.find((d) => d.date === date && !d.deleted);
}
export function dayTitle(db: Db, date: string) {
  return dayRecord(db, date)?.title || "";
}
export function openActions(db: Db): Action[] {
  return live(db.actions).filter((a) => a.status !== "Done");
}
export function notesFor(db: Db, customerId: string): Note[] {
  return live(db.notes).filter((n) => n.customerId === customerId);
}
export function settings(db: Db): Settings {
  return (db.settings.find((s) => s.id === "main") as Settings) || { id: "main", updatedAt: 0 };
}
export { isEvent };
