"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { setSessionCookie } from "@/lib/auth/session";
import { pinProblem } from "@/lib/auth/pin";
import { expireResetTokens, findValidResetToken } from "@/lib/auth/reset-tokens";

export type ResetState = { error?: string };

export async function resetPinAction(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const token = String(formData.get("token") ?? "");
  const pin = String(formData.get("pin") ?? "").trim();
  const pin2 = String(formData.get("pin2") ?? "").trim();
  if (!(await findValidResetToken(token))) return { error: "This link has expired or was already used. Ask for a new one." };
  const problem = pinProblem(pin);
  if (problem) return { error: problem };
  if (pin !== pin2) return { error: "The two PINs don't match." };
  const hash = await bcrypt.hash(pin, 12);
  // A new PIN signs out every other device (session_version goes up).
  const [row] = await db()`
    update owner set pin_hash = ${hash}, failed_pin_attempts = 0, locked_until = null,
      session_version = session_version + 1
    where id = 1 returning session_version
  `;
  await expireResetTokens();
  await setSessionCookie(row.session_version);
  redirect("/");
}
