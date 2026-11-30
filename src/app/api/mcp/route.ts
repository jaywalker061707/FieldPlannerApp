import { checkAgentKey } from "@/lib/server/agent-keys";
import { callTool, toolList, ToolError } from "@/lib/server/agent";

/**
 * The Field Planner's door for AI assistants (Copilot): a Model Context
 * Protocol server over plain HTTP ("streamable HTTP", JSON responses).
 * Sign in with a key made under More > Settings > Copilot access, sent as
 * "Authorization: Bearer fpk_…" (or an "x-api-key" header).
 */

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS =
  "This is Jay's BeeLine Field Planner: customers, daily route plans, visit history, meeting recaps and action items for field sales. " +
  "Look customers up with find_customers before changing them, and pass customer_id. You can add and rearrange things but never delete. " +
  "File meeting recaps with add_meeting_recap using a short summary, who was there, what was learned and next steps. Past days are locked.";

type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const rpcResult = (id: RpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const rpcError = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/**
 * The agent key can arrive as "Authorization: Bearer fpk_…", as a bare
 * "Authorization: fpk_…", or as "x-api-key: fpk_…", so whichever way
 * Copilot Studio's API-key setting sends it, it works.
 */
function keyFrom(request: Request) {
  const auth = (request.headers.get("authorization") || "").trim();
  const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1] || (auth.startsWith("fpk_") ? auth : "");
  return (bearer || request.headers.get("x-api-key") || "").trim() || null;
}

async function handle(msg: RpcRequest, canWrite: boolean) {
  const id = msg.id;
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion || "");
      return rpcResult(id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "beeline-field-planner", title: "BeeLine Field Planner", version: "2.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: toolList(canWrite) });
    case "tools/call": {
      const name = String(msg.params?.name || "");
      const args = (msg.params?.arguments as Record<string, unknown>) || {};
      try {
        const out = await callTool(name, args, canWrite);
        return rpcResult(id, { content: [{ type: "text", text: JSON.stringify(out, null, 1) }], structuredContent: out, isError: false });
      } catch (e) {
        if (e instanceof ToolError) return rpcResult(id, { content: [{ type: "text", text: e.message }], isError: true });
        console.error("mcp tool failed", name, e);
        return rpcResult(id, { content: [{ type: "text", text: "Something went wrong on the Field Planner side. Try again." }], isError: true });
      }
    }
    default:
      return rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

export async function POST(request: Request) {
  const key = await checkAgentKey(keyFrom(request));
  if (!key) {
    return Response.json(rpcError(null, -32001, "Missing or turned-off key. Make one in the Field Planner under More > Settings > Copilot access."), {
      status: 401,
      headers: { "www-authenticate": 'Bearer realm="field-planner"' },
    });
  }
  let body: RpcRequest | RpcRequest[];
  try {
    body = await request.json();
  } catch {
    return Response.json(rpcError(null, -32700, "Parse error"), { status: 400 });
  }
  const batch = Array.isArray(body) ? body : [body];
  const replies = [];
  for (const msg of batch) {
    if (msg.id === undefined || msg.id === null) continue; // notifications (e.g. notifications/initialized) need no reply
    replies.push(await handle(msg, key.canWrite));
  }
  if (!replies.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? replies : replies[0], { headers: { "cache-control": "no-store" } });
}

/** No server-to-client stream is offered. */
export async function GET() {
  return new Response("Use POST with a JSON-RPC message.", { status: 405, headers: { allow: "POST" } });
}
