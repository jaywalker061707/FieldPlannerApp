/**
 * Google Maps only takes a limited number of stops in one route link, so
 * a long day is split into legs. Each leg starts where the last one
 * ended, so following them in order drives the whole day.
 */
export const MAX_STOPS_PER_MAPS_LINK = 10;

export function splitIntoLegs<T>(stops: T[], max = MAX_STOPS_PER_MAPS_LINK): T[][] {
  if (max < 2) throw new Error("A leg needs room for at least two stops.");
  if (stops.length <= max) return stops.length ? [stops] : [];
  const legs: T[][] = [];
  let start = 0;
  while (start < stops.length - 1) {
    const leg = stops.slice(start, start + max);
    legs.push(leg);
    start += max - 1; // the next leg starts at this leg's last stop
  }
  return legs;
}

export function mapsDirectionsUrl(places: string[]): string {
  return "https://www.google.com/maps/dir/" + places.map(encodeURIComponent).join("/");
}

/** Puts ids back in the order the route service returned. Unknown ids stay at the end, in their old order. */
export function applyOrder<T extends { id: string }>(items: T[], orderedIds: string[]): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: T[] = [];
  for (const id of orderedIds) {
    const it = byId.get(id);
    if (it) {
      out.push(it);
      byId.delete(id);
    }
  }
  for (const it of items) if (byId.has(it.id)) out.push(it);
  return out;
}
