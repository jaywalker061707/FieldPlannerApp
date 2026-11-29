/**
 * Best driving order for a day's stops, from Google's Routes API
 * (computeRoutes with optimizeWaypointOrder). Needs GOOGLE_MAPS_API_KEY
 * in Vercel. Google allows up to 25 stops in between the start and end.
 */
export const MAX_ROUTE_STOPS = 25;

export type RouteStop = { id: string; address: string };
export type RouteResult =
  | { ok: true; orderedIds: string[]; meters?: number; seconds?: number }
  | { ok: false; error: string };

export function routingConfigured() {
  return !!process.env.GOOGLE_MAPS_API_KEY;
}

export async function optimizeRoute(input: {
  stops: RouteStop[];
  start?: string;
  end?: string;
}): Promise<RouteResult> {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return { ok: false, error: "Route ordering isn't switched on yet (no Google key in Settings on Vercel)." };
  const stops = input.stops.filter((s) => s.address.trim());
  if (stops.length < 2) return { ok: false, error: "Add at least two stops with an address." };

  // No start address: begin at the first stop and loop back to it.
  const fixedFirst = input.start ? null : stops[0];
  const middle = fixedFirst ? stops.slice(1) : stops;
  if (middle.length > MAX_ROUTE_STOPS) {
    return { ok: false, error: `Google can order up to ${MAX_ROUTE_STOPS} stops at once. Split the day, or order part of it.` };
  }
  const start = input.start || fixedFirst!.address;
  const end = input.end || start;

  const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": key,
      "x-goog-fieldmask": "routes.optimizedIntermediateWaypointIndex,routes.distanceMeters,routes.duration",
    },
    body: JSON.stringify({
      origin: { address: start },
      destination: { address: end },
      intermediates: middle.map((s) => ({ address: s.address })),
      travelMode: "DRIVE",
      optimizeWaypointOrder: true,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    console.error("routes api", response.status, await response.text());
    return { ok: false, error: "Google couldn't work out a route. Check that each stop's address is complete." };
  }
  const json = (await response.json()) as {
    routes?: { optimizedIntermediateWaypointIndex?: number[]; distanceMeters?: number; duration?: string }[];
  };
  const route = json.routes?.[0];
  const order = route?.optimizedIntermediateWaypointIndex;
  if (!route || !order || order.length !== middle.length) {
    return { ok: false, error: "Google didn't return an order for these stops." };
  }
  const orderedIds = [...(fixedFirst ? [fixedFirst.id] : []), ...order.map((i) => middle[i].id)];
  return {
    ok: true,
    orderedIds,
    meters: route.distanceMeters,
    seconds: route.duration ? parseInt(route.duration, 10) : undefined,
  };
}
