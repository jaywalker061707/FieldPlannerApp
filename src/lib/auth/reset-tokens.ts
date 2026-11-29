import { createHash, randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { db } from "@/lib/db";

export const RESET_LINK_MINUTES = 30;
export const MAX_RESET_EMAILS_PER_HOUR = 3;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** A new single-use reset token, or null after too many reset emails this hour. */
export async function createResetToken(): Promise<string | null> {
  const sql = db();
  const [{ recent }] = await sql`
    select count(*)::int as recent from pin_reset_tokens
    where created_at > now() - interval '1 hour'
  `;
  if (recent >= MAX_RESET_EMAILS_PER_HOUR) return null;
  const token = randomBytes(32).toString("base64url");
  await sql`
    insert into pin_reset_tokens (token_hash, expires_at)
    values (${hashToken(token)}, now() + make_interval(mins => ${RESET_LINK_MINUTES}))
  `;
  return token;
}

export async function findValidResetToken(token: string): Promise<{ id: string } | null> {
  if (!token || token.length > 100) return null;
  const [row] = await db()`
    select id from pin_reset_tokens
    where token_hash = ${hashToken(token)} and used_at is null and expires_at > now()
  `;
  return row ? { id: row.id } : null;
}

export async function expireResetTokens() {
  await db()`update pin_reset_tokens set used_at = now() where used_at is null`;
}

/** The site's own address, for links in emails (never the request's Host header in production). */
export async function siteUrl(): Promise<string> {
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (production) return `https://${production}`;
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
