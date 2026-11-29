"use client";

import { useActionState } from "react";
import Link from "next/link";
import { AuthHeader } from "@/components/brand";
import { loginAction, type LoginState } from "./actions";

export function LoginForm() {
  const [state, formAction, pending] = useActionState(loginAction, {} as LoginState);
  return (
    <div className="auth">
      <form action={formAction}>
        <AuthHeader subtitle="Field Planner" />
        <label htmlFor="pin">PIN</label>
        <input id="pin" name="pin" className="pin" type="password" inputMode="numeric" autoComplete="current-password" autoFocus required />
        {state.error && <p className="err">{state.error}</p>}
        <button className="primary" type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
        <p className="small" style={{ textAlign: "center", marginTop: 14 }}>
          <Link href="/forgot-pin">Forgot PIN?</Link>
        </p>
      </form>
    </div>
  );
}
