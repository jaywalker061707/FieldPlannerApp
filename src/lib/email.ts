/**
 * Sends email through Resend's HTTP API (https://resend.com). Needs
 * RESEND_API_KEY in Vercel, and the sender domain (familykitchentable.com, shared with Kitchen Table) verified in Resend
 * (Domains). EMAIL_FROM overrides the sender if it ever needs to change.
 */
const DEFAULT_FROM = "BeeLine Field Planner <reset@familykitchentable.com>";

export function emailIsConfigured() {
  return !!process.env.RESEND_API_KEY;
}

export async function sendEmail(message: {
  to: string;
  subject: string;
  text: string;
  html: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not set.");

  // RESEND_API_URL is only for local testing; leave it unset in Vercel.
  const response = await fetch(process.env.RESEND_API_URL ?? "https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || DEFAULT_FROM,
      ...message,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Resend ${response.status}: ${await response.text()}`);
  }
}

/** "jay@example.com" -> "j••@example.com", to confirm where a link went without showing it all. */
export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return "your email";
  return `${name.slice(0, 1)}••@${domain}`;
}

export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}
