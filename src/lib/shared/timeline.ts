import type { Action, Contact, Customer, FileRef, Note, Stop } from "./types";

export type TimelineKind = "visit" | "event" | "recap" | "note" | "action" | "file";

export type TimelineItem = {
  key: string;
  kind: TimelineKind;
  date: string; // YYYY-MM-DD
  sortAt: number;
  title: string;
  detail: string;
  status?: string;
  author: "Jay" | "Copilot";
  recordId: string;
  collection: "stops" | "notes" | "actions" | "customers";
  note?: Note;
};

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();
const dayOf = (ms?: number) => {
  if (!ms) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const authorOf = (r: { by?: string }) => (r.by === "copilot" ? "Copilot" : "Jay");

/** Does this stop or action belong to the customer? Linked by id, or (for old unlinked ones) by business name. */
export function belongsTo(rec: { customerId?: string | null; business?: string }, c: Customer): boolean {
  if (rec.customerId) return rec.customerId === c.id;
  return !!rec.business && norm(rec.business) === norm(c.name);
}

export function buildTimeline(
  c: Customer,
  data: { stops: Stop[]; actions: Action[]; notes: Note[] },
): TimelineItem[] {
  const out: TimelineItem[] = [];
  for (const s of data.stops) {
    if (s.deleted || s.kind === "event" || !belongsTo(s, c)) continue;
    out.push({
      key: "stop:" + s.id,
      kind: "visit",
      date: s.date,
      sortAt: Number(s.updatedAt) || 0,
      title: s.activity || "Visit",
      detail: s.notes || "",
      status: s.status,
      author: authorOf(s),
      recordId: s.id,
      collection: "stops",
    });
  }
  for (const n of data.notes) {
    if (n.deleted || n.customerId !== c.id) continue;
    out.push({
      key: "note:" + n.id,
      kind: n.type === "recap" ? "recap" : "note",
      date: n.date,
      sortAt: Number(n.updatedAt) || 0,
      title: n.type === "recap" ? "Meeting recap" : "Note",
      detail: n.summary || n.body || "",
      author: n.author === "Copilot" ? "Copilot" : authorOf(n),
      recordId: n.id,
      collection: "notes",
      note: n,
    });
  }
  for (const a of data.actions) {
    if (a.deleted || !belongsTo(a, c)) continue;
    out.push({
      key: "action:" + a.id,
      kind: "action",
      date: a.completed || a.due || dayOf(a.updatedAt),
      sortAt: Number(a.updatedAt) || 0,
      title: "Action item",
      detail: a.desc + (a.notes ? " · " + a.notes : ""),
      status: a.status,
      author: authorOf(a),
      recordId: a.id,
      collection: "actions",
    });
  }
  for (const f of customerFiles(c)) {
    out.push({
      key: "file:" + f.id,
      kind: "file",
      date: dayOf(f.addedAt) || "",
      sortAt: f.addedAt || 0,
      title: "File added",
      detail: f.name,
      author: "Jay",
      recordId: c.id,
      collection: "customers",
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.sortAt - a.sortAt);
}

/** Groups already-sorted items by "YYYY-MM". Undated items go last. */
export function groupByMonth(items: TimelineItem[]): { month: string; items: TimelineItem[] }[] {
  const groups: { month: string; items: TimelineItem[] }[] = [];
  for (const it of items) {
    const month = it.date ? it.date.slice(0, 7) : "";
    const last = groups[groups.length - 1];
    if (last && last.month === month) last.items.push(it);
    else groups.push({ month, items: [it] });
  }
  return groups;
}

export function searchTimeline(items: TimelineItem[], q: string): TimelineItem[] {
  const needle = norm(q);
  if (!needle) return items;
  return items.filter((it) => {
    const n = it.note;
    const hay = [it.title, it.detail, it.status, n?.attendees, n?.learned, n?.body, ...(n?.nextSteps ?? [])].join(" ");
    return norm(hay).includes(needle);
  });
}

/** The old single billFile plus the files list, without saving anything. */
export function customerFiles(c: Customer): FileRef[] {
  const arr = (c.files || []).slice();
  if (c.billFile && !arr.some((f) => f.path === c.billFile)) {
    const ext = (/\.([a-z0-9]+)$/i.exec(c.billFile)?.[1] || "").toLowerCase();
    arr.unshift({ id: legacyFileId(c.id), name: "File." + ext, path: c.billFile, ext, legacy: true });
  }
  return arr;
}

/** A stable id for the old single bill photo, so it can live in the files table. */
export function legacyFileId(customerId: string) {
  return "bill-" + customerId;
}

/** Everyone on file for a customer, main contact first. Old records only have the single contact fields. */
export function customerContacts(c: Customer): Contact[] {
  const list = (c.contacts || []).filter((x) => x && (x.name || x.phone || x.email));
  if (!list.length && (c.contact || c.phone || c.email)) {
    return [{ id: "main", name: c.contact || "", phone: c.phone || "", email: c.email || "", main: true }];
  }
  return list.slice().sort((a, b) => Number(!!b.main) - Number(!!a.main));
}

/** Notes, recaps, and visits that have a note written on them. */
export function isNoteItem(t: TimelineItem): boolean {
  return t.kind === "recap" || t.kind === "note" || (t.kind === "visit" && !!t.detail.trim());
}

/**
 * How many notes each customer has (visit notes, notes and recaps), by customer id.
 * Built in one pass so the customer list stays fast.
 */
export function noteCounts(customers: Customer[], data: { stops: Stop[]; notes: Note[] }): Map<string, number> {
  const out = new Map<string, number>();
  const byName = new Map<string, string>();
  for (const c of customers) byName.set(norm(c.name), c.id);
  const bump = (id: string | undefined) => id && out.set(id, (out.get(id) || 0) + 1);
  for (const s of data.stops) {
    if (s.deleted || s.kind === "event" || !String(s.notes || "").trim()) continue;
    bump(s.customerId || byName.get(norm(s.business)));
  }
  for (const n of data.notes) if (!n.deleted) bump(n.customerId);
  return out;
}
