import { requireApiSession } from "@/lib/auth/session";
import { isCollection } from "@/lib/shared/types";
import { undoLastAgentChange } from "@/lib/server/undo";

export async function POST(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as { collection?: string; id?: string };
  if (!isCollection(body.collection) || typeof body.id !== "string") return Response.json({ error: "bad_request" }, { status: 400 });
  const result = await undoLastAgentChange(body.collection, body.id);
  return Response.json(result, { status: result.ok ? 200 : 404 });
}
