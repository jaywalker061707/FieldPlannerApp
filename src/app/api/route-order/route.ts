import { requireApiSession } from "@/lib/auth/session";
import { optimizeRoute, type RouteStop } from "@/lib/server/routing";

/** Body: { stops: [{id, address}], start?, end? }. Returns the best driving order of the stop ids. */
export async function POST(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { stops?: RouteStop[]; start?: string; end?: string };
  const stops = Array.isArray(body.stops)
    ? body.stops.filter((s) => s && typeof s.id === "string" && typeof s.address === "string")
    : [];
  const result = await optimizeRoute({ stops, start: body.start, end: body.end });
  return Response.json(result, { status: result.ok ? 200 : 400 });
}
