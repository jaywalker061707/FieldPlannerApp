import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

/** Makes a key. Only its hash is stored; the key itself is shown once. */
export async function createAgentKey(name: string, canWrite: boolean) {
  const key = "fpk_" + randomBytes(24).toString("base64url");
  await db()`insert into agent_keys (name, key_hash, can_write) values (${name.slice(0, 60)}, ${hash(key)}, ${canWrite})`;
  return key;
}

export async function listAgentKeys() {
  return db()`select id, name, can_write, created_at, last_used_at, revoked_at from agent_keys order by created_at desc`;
}

export async function revokeAgentKey(id: string) {
  await db()`update agent_keys set revoked_at = now() where id = ${id}::uuid and revoked_at is null`;
}

/** The key's permissions, or null if it's unknown or turned off. */
export async function checkAgentKey(key: string | null): Promise<{ id: string; canWrite: boolean } | null> {
  if (!key || !key.startsWith("fpk_") || key.length > 100) return null;
  const [row] = await db()`
    update agent_keys set last_used_at = now()
    where key_hash = ${hash(key)} and revoked_at is null
    returning id, can_write
  `;
  return row ? { id: row.id, canWrite: row.can_write } : null;
}
