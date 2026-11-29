import { requireApiSession } from "@/lib/auth/session";
import { extOf, MAX_FILE_BYTES, saveFile } from "@/lib/server/files";

/** Upload one customer file (multipart: file, id, customerId). The device then saves the reference on the customer. */
export async function POST(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const form = await request.formData();
  const file = form.get("file");
  const id = String(form.get("id") || "");
  const customerId = String(form.get("customerId") || "") || null;
  const name = String(form.get("name") || (file instanceof File ? file.name : "") || "file");
  if (!(file instanceof Blob) || !/^[\w-]{1,100}$/.test(id)) {
    return Response.json({ error: "bad_upload" }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return Response.json({ error: "too_large", max: MAX_FILE_BYTES }, { status: 413 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = String(form.get("ext") || extOf(name) || "bin");
  const saved = await saveFile({ id, customerId, name, ext, bytes });
  return Response.json({ ok: true, id, ext, ...saved });
}
