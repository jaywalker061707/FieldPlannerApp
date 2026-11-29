"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { clearSessionCookie, setSessionCookie } from "@/lib/auth/session";
import { clearFailedAttempts, lockMessage, recordFailedAttempt } from "@/lib/auth/pin";

export type LoginState = { error?: string };

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const pin = String(formData.get("pin") ?? "").trim();
  if (!pin) return { error: "Enter your PIN." };
  const [owner] = await db()`select pin_hash, locked_until, session_version from owner where id = 1`;
  if (!owner) redirect("/setup");
  const locked = lockMessage(owner.locked_until);
  if (locked) return { error: locked };
  if (!(await bcrypt.compare(pin, owner.pin_hash))) {
    return { error: (await recordFailedAttempt()) ?? "Wrong PIN. Try again." };
  }
  await clearFailedAttempts();
  await setSessionCookie(owner.session_version);
  redirect("/");
}

export async function signOutAction() {
  await clearSessionCookie();
  redirect("/login");
}
