"use client";

import { useActionState } from "react";
import { AuthHeader } from "@/components/brand";
import { resetPinAction, type ResetState } from "./actions";

export function ResetForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(resetPinAction, {} as ResetState);
  return (
    <div className="auth">
      <form action={formAction}>
        <AuthHeader subtitle="Set a new PIN" />
        <input type="hidden" name="token" value={token} />
        <label htmlFor="pin">New PIN</label>
        <input id="pin" name="pin" className="pin" type="password" inputMode="numeric" autoComplete="new-password" required />
        <label htmlFor="pin2">Same PIN again</label>
        <input id="pin2" name="pin2" className="pin" type="password" inputMode="numeric" autoComplete="new-password" required />
        {state.error && <p className="err">{state.error}</p>}
        <button className="primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save new PIN"}</button>
      </form>
    </div>
  );
}
