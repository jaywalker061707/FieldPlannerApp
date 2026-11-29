import type { Stop } from "./types";

export const isEvent = (s: Stop) => s.kind === "event";

/** The day's business stops in the chosen route order (ord, then time), as the old app did. */
export function sortByRoute(stops: Stop[]): Stop[] {
  return stops
    .slice()
    .sort(
      (a, b) =>
        (a.ord ?? 9999) - (b.ord ?? 9999) ||
        String(a.time || "99").localeCompare(String(b.time || "99")),
    );
}

/**
 * Moves one stop to a new position (0-based, clamped) and returns the
 * whole list with ord renumbered 0..n-1. Only stops whose ord actually
 * changed need saving.
 */
export function moveTo(list: Stop[], id: string, toIndex: number): Stop[] {
  const from = list.findIndex((s) => s.id === id);
  if (from < 0) return list;
  const to = Math.max(0, Math.min(list.length - 1, Math.round(toIndex)));
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** The stops whose ord differs from their position, with the new ord. */
export function ordChanges(ordered: Stop[]): { id: string; ord: number }[] {
  const out: { id: string; ord: number }[] = [];
  ordered.forEach((s, i) => {
    if (s.ord !== i) out.push({ id: s.id, ord: i });
  });
  return out;
}

export function nextOrd(stops: Stop[]): number {
  return stops.reduce((m, s) => Math.max(m, (s.ord ?? -1) + 1), 0);
}
