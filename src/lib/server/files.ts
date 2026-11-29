import { createHash } from "node:crypto";
import { db } from "@/lib/db";

/** Vercel caps a request body at about 4.5 MB; photos are shrunk on the device first. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

const MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  pdf: "application/pdf",
  csv: "text/csv",
  txt: "text/plain",
  rtf: "application/rtf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export const mimeFor = (ext: string) => MIME[ext.toLowerCase()] ?? "application/octet-stream";
export const extOf = (name: string) => (/\.([a-z0-9]+)$/i.exec(name || "")?.[1] || "").toLowerCase();
export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export async function saveFile(f: {
  id: string;
  customerId: string | null;
  name: string;
  ext: string;
  bytes: Uint8Array;
  legacyPath?: string | null;
}) {
  const hash = sha256(f.bytes);
  await db()`
    insert into files (id, customer_id, name, ext, mime, size, sha256, bytes, legacy_path)
    values (${f.id}, ${f.customerId}, ${f.name}, ${f.ext}, ${mimeFor(f.ext)}, ${f.bytes.length},
            ${hash}, ${"\\x" + Buffer.from(f.bytes).toString("hex")}::bytea, ${f.legacyPath ?? null})
    on conflict (id) do nothing
  `;
  return { size: f.bytes.length, sha256: hash };
}

export async function readFile(id: string) {
  const [row] = await db()`
    select name, mime, encode(bytes, 'base64') as b64 from files where id = ${id} and not deleted
  `;
  if (!row) return null;
  return { name: row.name as string, mime: row.mime as string, bytes: Buffer.from(row.b64 as string, "base64") };
}

/** Soft delete: the bytes stay so it can be brought back. */
export async function hideFile(id: string) {
  await db()`update files set deleted = true where id = ${id}`;
}
