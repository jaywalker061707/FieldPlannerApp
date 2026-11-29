"use client";

import { useActionState } from "react";
import { AuthHeader } from "@/components/brand";
import { setupAction, type SetupState } from "./actions";

export function SetupForm() {
  const [state, formAction, pending] = useActionState(setupAction, {} as SetupState);
  return (
    <div className="auth">
      <form action={formAction}>
        <AuthHeader subtitle="First-time setup" />
        <p className="small muted">Choose the PIN you&apos;ll use to sign in on every device.</p>
        <label htmlFor="code">Setup code (from Vercel)</label>
        <input id="code" name="code" autoComplete="off" required />
        <label htmlFor="pin">New PIN (numbers, 4 to 12 digits)</label>
        <input id="pin" name="pin" className="pin" type="password" inputMode="numeric" autoComplete="new-password" required />
        <label htmlFor="pin2">Same PIN again</label>
        <input id="pin2" name="pin2" className="pin" type="password" inputMode="numeric" autoComplete="new-password" required />
        <label htmlFor="email">Email for forgot-PIN links</label>
        <input id="email" name="email" type="email" autoComplete="email" />
        {state.error && <p className="err">{state.error}</p>}
        <button className="primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save and sign in"}</button>
      </form>
    </div>
  );
}
