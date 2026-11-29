import { requireApiSession } from "@/lib/auth/session";
import { applyChanges, changeProblem, changesSince, MAX_PUSH, type Change } from "@/lib/server/records";

/**
 * One round trip of live sync: the device sends whatever it has waiting
 * ("push"), and gets back everything that changed since its cursor.
 */
export async function POST(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;

  let body: { push?: unknown; cursor?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "bad_json" }, { status: 400 });
  }
  const push = Array.isArray(body.push) ? body.push : [];
  if (push.length > MAX_PUSH) {
    return Response.json({ error: "too_many", max: MAX_PUSH }, { status: 413 });
  }
  const rejected: { index: number; reason: string }[] = [];
  const valid: Change[] = [];
  push.forEach((c, index) => {
    const reason = changeProblem(c);
    if (reason) rejected.push({ index, reason });
    else valid.push(c as Change);
  });

  const saved = await applyChanges(
    // Anything a signed-in device saves is Jay's edit, even on a record Copilot made.
    valid.map((c) => ({ collection: c.collection, record: { ...c.record, by: "jay" } })),
    "jay",
  );
  const cursor = Number(body.cursor) || 0;
  const pulled = await changesSince(cursor);
  return Response.json(
    { saved, rejected, ...pulled, serverTime: Date.now() },
    { headers: { "cache-control": "no-store" } },
  );
}
