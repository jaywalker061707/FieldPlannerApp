import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const [owner] = await db()`select 1 from owner where id = 1`;
  if (owner) redirect("/login");
  return <SetupForm />;
}
