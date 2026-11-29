import { clearSessionCookie } from "@/lib/auth/session";

export async function POST(request: Request) {
  await clearSessionCookie();
  return Response.redirect(new URL("/login", request.url), 303);
}
