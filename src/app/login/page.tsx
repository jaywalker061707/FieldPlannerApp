import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isSignedIn } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const [owner] = await db()`select 1 from owner where id = 1`;
  if (!owner) redirect("/setup");
  if (await isSignedIn()) redirect("/");
  return <LoginForm />;
}
