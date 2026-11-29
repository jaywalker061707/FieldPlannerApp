"use server";

import { timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { setSessionCookie } from "@/lib/auth/session";
import { pinProblem } from "@/lib/auth/pin";
import { looksLikeEmail } from "@/lib/email";

export type SetupState = { error?: string };

function codeMatches(given: string, expected: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * First-time setup: choose the PIN. Only works while no PIN exists yet,
 * and only with SETUP_CODE (set in Vercel), so nobody else can claim it.
 */
export async function setupAction(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const expected = process.env.SETUP_CODE;
  if (!expected) return { error: "SETUP_CODE isn't set in Vercel yet." };
  const code = String(formData.get("code") ?? "").trim();
  const pin = String(formData.get("pin") ?? "").trim();
  const pin2 = String(formData.get("pin2") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  if (!codeMatches(code, expected)) return { error: "That setup code isn't right." };
  const problem = pinProblem(pin);
  if (problem) return { error: problem };
  if (pin !== pin2) return { error: "The two PINs don't match." };
  if (email && !looksLikeEmail(email)) return { error: "That email doesn't look right." };
  const hash = await bcrypt.hash(pin, 12);
  const rows = await db()`
    insert into owner (id, pin_hash, email) values (1, ${hash}, ${email || null})
    on conflict (id) do nothing
    returning session_version
  `;
  if (!rows.length) return { error: "A PIN is already set. Sign in instead." };
  await setSessionCookie(rows[0].session_version);
  redirect("/");
}
