import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

const COOKIE_NAME = "fp_session";
/** Long, because this is used in the field: signing in again in a parking lot is the thing to avoid. */
const SESSION_DAYS = 90;

function getSecretKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET environment variable is not set.");
  return new TextEncoder().encode(secret);
}

/** "v" is the owner's session_version: bumping it (PIN change or reset) signs out every device. */
export async function setSessionCookie(version: number) {
  const token = await new SignJWT({ v: version })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(getSecretKey());
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(COOKIE_NAME);
}

async function readVersion(): Promise<number | null> {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    return typeof payload.v === "number" ? payload.v : null;
  } catch {
    return null;
  }
}

/** True when this request carries a valid, current session. */
export async function isSignedIn(): Promise<boolean> {
  const v = await readVersion();
  if (v === null) return false;
  const [row] = await db()`select session_version from owner where id = 1`;
  return !!row && row.session_version === v;
}

/** For API routes: null when signed in, or a 401 response to return. */
export async function requireApiSession(): Promise<Response | null> {
  if (await isSignedIn()) return null;
  return Response.json(
    { error: "signed_out", message: "Sign in again to keep syncing. Nothing on this device is lost." },
    { status: 401, headers: { "cache-control": "no-store" } },
  );
}
