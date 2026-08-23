"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signIn, signUp, type AuthState } from "@/app/actions/auth";

const initial: AuthState = { error: null };

export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const [state, action, pending] = useActionState(
    mode === "signup" ? signUp : signIn,
    initial,
  );

  return (
    <form action={action} className="card" style={{ display: "grid", gap: 12 }}>
      <h1 style={{ margin: 0, fontSize: 22 }}>
        {mode === "signup" ? "Create an account" : "Sign in"}
      </h1>

      {mode === "signup" && (
        <label>
          <span className="small muted">Name</span>
          <input name="name" autoComplete="name" />
        </label>
      )}

      <label>
        <span className="small muted">Email</span>
        <input name="email" type="email" required autoComplete="email" />
      </label>

      <label>
        <span className="small muted">Password</span>
        <input
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
        />
      </label>

      {state.error && (
        <div className="notice bad small" role="alert">
          {state.error}
        </div>
      )}

      <button className="primary" type="submit" disabled={pending}>
        {pending ? "…" : mode === "signup" ? "Create account" : "Sign in"}
      </button>

      <p className="small muted" style={{ margin: 0 }}>
        {mode === "signup" ? (
          <>
            Already have an account? <Link href="/login">Sign in</Link>
          </>
        ) : (
          <>
            New here? <Link href="/login?mode=signup">Create an account</Link>
          </>
        )}
      </p>
    </form>
  );
}
