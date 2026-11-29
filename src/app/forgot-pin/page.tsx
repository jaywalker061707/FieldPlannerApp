"use client";

import { useActionState } from "react";
import Link from "next/link";
import { AuthHeader } from "@/components/brand";
import { requestPinResetAction, type ForgotPinState } from "./actions";

export default function ForgotPinPage() {
  const [state, formAction, pending] = useActionState(
    async () => requestPinResetAction(),
    {} as ForgotPinState,
  );
  return (
    <div className="auth">
      <form action={formAction}>
        <AuthHeader subtitle="Forgot PIN" />
        {state.sentTo ? (
          <p className="ok">Sent a reset link to {state.sentTo}. It works once, for 30 minutes.</p>
        ) : (
          <>
            <p className="small muted">We&apos;ll email a link to set a new PIN.</p>
            {state.error && <p className="err">{state.error}</p>}
            <button className="primary" type="submit" disabled={pending}>{pending ? "Sending…" : "Email me a reset link"}</button>
          </>
        )}
        <p className="small" style={{ textAlign: "center", marginTop: 14 }}><Link href="/login">Back to sign in</Link></p>
      </form>
    </div>
  );
}
