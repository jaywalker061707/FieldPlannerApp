import { ResetForm } from "./reset-form";

export const dynamic = "force-dynamic";

export default async function ResetPinPage({ searchParams }: PageProps<"/reset-pin">) {
  const { token } = await searchParams;
  return <ResetForm token={typeof token === "string" ? token : ""} />;
}
