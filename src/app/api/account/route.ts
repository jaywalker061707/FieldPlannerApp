import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { requireApiSession, setSessionCookie } from "@/lib/auth/session";
import { pinProblem } from "@/lib/auth/pin";
import { looksLikeEmail } from "@/lib/email";
import { createAgentKey, listAgentKeys, revokeAgentKey } from "@/lib/server/agent-keys";

const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** Settings that live on the server: reset email, PIN, Copilot keys. */
export async function POST(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const op = String(body.op || "");

  if (op === "email") {
    const email = String(body.email || "").trim();
    if (email && !looksLikeEmail(email)) return fail("That email doesn't look right.");
    await db()`update owner set email = ${email || null} where id = 1`;
  } else if (op === "pin") {
    const [owner] = await db()`select pin_hash from owner where id = 1`;
    if (!(await bcrypt.compare(String(body.current || ""), owner.pin_hash))) return fail("Your current PIN isn't right.");
    const pin = String(body.pin || "").trim();
    const problem = pinProblem(pin);
    if (problem) return fail(problem);
    if (pin !== String(body.pin2 || "").trim()) return fail("The two new PINs don't match.");
    const [row] = await db()`
      update owner set pin_hash = ${await bcrypt.hash(pin, 12)}, session_version = session_version + 1
      where id = 1 returning session_version
    `;
    await setSessionCookie(row.session_version); // this device stays signed in
  } else if (op === "createKey") {
    const key = await createAgentKey(String(body.name || "Copilot"), body.canWrite !== false);
    return Response.json({ ok: true, key });
  } else if (op === "revokeKey") {
    await revokeAgentKey(String(body.id || ""));
  } else if (op !== "get") {
    return fail("Unknown request.");
  }
  const [owner] = await db()`select email from owner where id = 1`;
  return Response.json({ ok: true, email: owner?.email || "", keys: await listAgentKeys() }, { headers: { "cache-control": "no-store" } });
}
