"use server";

import { db } from "@/lib/db";
import { emailIsConfigured, maskEmail, sendEmail } from "@/lib/email";
import { RESET_LINK_MINUTES, createResetToken, siteUrl } from "@/lib/auth/reset-tokens";

export type ForgotPinState = { error?: string; sentTo?: string };

export async function requestPinResetAction(): Promise<ForgotPinState> {
  if (!emailIsConfigured()) return { error: "Email reset isn't switched on for this site yet (RESEND_API_KEY)." };
  const [owner] = await db()`select email from owner where id = 1`;
  if (!owner?.email) {
    return { error: "There's no email on file. If a device is still signed in, add one under More, Settings." };
  }
  const token = await createResetToken();
  if (!token) return { error: "A few reset emails were already sent in the last hour. Check your inbox and spam folder." };
  const link = `${await siteUrl()}/reset-pin?token=${token}`;
  try {
    await sendEmail({
      to: owner.email,
      subject: "Reset your Field Planner PIN",
      text: `Someone asked to reset your BeeLine Field Planner PIN.\n\nSet a new PIN here (the link works once, for ${RESET_LINK_MINUTES} minutes):\n${link}\n\nIf this wasn't you, ignore this email. Your PIN hasn't changed.`,
      html: `<p>Someone asked to reset your BeeLine Field Planner PIN.</p><p><a href="${link}">Set a new PIN</a> (the link works once, for ${RESET_LINK_MINUTES} minutes).</p><p>If this wasn't you, ignore this email. Your PIN hasn't changed.</p>`,
    });
  } catch (error) {
    console.error("pin reset email failed", error);
    return { error: "The email couldn't be sent. Try again in a few minutes." };
  }
  return { sentTo: maskEmail(owner.email) };
}
