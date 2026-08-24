"use client";

import Link from "next/link";
import { useActionState } from "react";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { signIn, signUp, type AuthState } from "@/app/actions/auth";

const initial: AuthState = { error: null };

export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const [state, action, pending] = useActionState(
    mode === "signup" ? signUp : signIn,
    initial,
  );
  const isSignup = mode === "signup";
  const errorId = state.error ? "auth-error" : undefined;

  return (
    <form action={action} className="stack-5">
      <div className="stack-2">
        <h1 className="display-m">{isSignup ? "Create an account" : "Sign in"}</h1>
        <p className="small dim">
          {isSignup
            ? "You need one to keep progress and to build courses."
            : "Welcome back."}
        </p>
      </div>

      {state.error && (
        <p className="notice notice-danger" id="auth-error" role="alert">
          <WarningCircleIcon size={16} />
          <span>{state.error}</span>
        </p>
      )}

      {isSignup && (
        <div className="field">
          <label className="field-label" htmlFor="auth-name">
            Name
          </label>
          <input
            id="auth-name"
            className="input"
            name="name"
            autoComplete="name"
            placeholder="What should the tutor call you?"
          />
        </div>
      )}

      <div className="field">
        <label className="field-label" htmlFor="auth-email">
          Email
        </label>
        <input
          id="auth-email"
          className="input"
          name="email"
          type="email"
          required
          autoComplete="email"
          aria-describedby={errorId}
        />
      </div>

      <div className="field">
        <label className="field-label" htmlFor="auth-password">
          Password
        </label>
        <input
          id="auth-password"
          className="input"
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete={isSignup ? "new-password" : "current-password"}
          aria-describedby={isSignup ? "auth-pw-hint" : errorId}
        />
        {isSignup && (
          <span className="field-hint" id="auth-pw-hint">
            At least 8 characters.
          </span>
        )}
      </div>

      <button className="btn btn-primary btn-lg" type="submit" disabled={pending}>
        {pending ? "Working" : isSignup ? "Create account" : "Sign in"}
      </button>

      <p className="small dim">
        {isSignup ? (
          <>
            Already have an account?{" "}
            <Link href="/login" style={{ color: "var(--accent)", fontWeight: 600 }}>
              Sign in
            </Link>
          </>
        ) : (
          <>
            New here?{" "}
            <Link
              href="/login?mode=signup"
              style={{ color: "var(--accent)", fontWeight: 600 }}
            >
              Create an account
            </Link>
          </>
        )}
      </p>
    </form>
  );
}
