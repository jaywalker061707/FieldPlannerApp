import { requireApiSession } from "@/lib/auth/session";
import { readFile } from "@/lib/server/files";

export async function GET(_request: Request, ctx: RouteContext<"/api/files/[id]">) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const { id } = await ctx.params;
  const file = await readFile(id);
  if (!file) return Response.json({ error: "not_found" }, { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "content-type": file.mime,
      "content-disposition": `inline; filename="${file.name.replace(/[^\w.\- ]+/g, "_")}"`,
      "cache-control": "private, max-age=31536000, immutable",
    },
  });
}
