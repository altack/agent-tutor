"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { EyeIcon, EyeSlashIcon, WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { signIn, signUp, type AuthState } from "@/app/actions/auth";

const initial: AuthState = { error: null };

export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const [state, action, pending] = useActionState(mode === "signup" ? signUp : signIn, initial);
  const [show, setShow] = useState(false);
  const isSignup = mode === "signup";
  const errorId = state.error ? "auth-error" : undefined;

  return (
    <form action={action} className="auth-form">
      <div>
        <h1>{isSignup ? "Create your account" : "Welcome back"}</h1>
        <p>
          {isSignup
            ? "One account keeps your progress and the courses you build."
            : "Sign in to pick up where you left off."}
        </p>
      </div>

      {state.error && (
        <p className="auth-alert" id="auth-error" role="alert">
          <WarningCircleIcon size={17} weight="fill" />
          <span>{state.error}</span>
        </p>
      )}

      {isSignup && (
        <div className="ui-field">
          <label className="ui-label" htmlFor="auth-name">
            Name
          </label>
          <input
            id="auth-name"
            className="ui-input"
            name="name"
            autoComplete="name"
            placeholder="What should the tutor call you?"
          />
        </div>
      )}

      <div className="ui-field">
        <label className="ui-label" htmlFor="auth-email">
          Email
        </label>
        <input
          id="auth-email"
          className="ui-input"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          aria-describedby={errorId}
        />
      </div>

      <div className="ui-field">
        <label className="ui-label" htmlFor="auth-password">
          Password
        </label>
        <span className="auth-pw">
          <input
            id="auth-password"
            className="ui-input"
            name="password"
            type={show ? "text" : "password"}
            required
            minLength={8}
            autoComplete={isSignup ? "new-password" : "current-password"}
            aria-describedby={isSignup ? "auth-pw-hint" : errorId}
          />
          <button
            type="button"
            className="ui-icon-btn plain sm"
            aria-label={show ? "Hide password" : "Show password"}
            aria-pressed={show}
            onClick={() => setShow((v) => !v)}
          >
            {show ? <EyeSlashIcon size={16} /> : <EyeIcon size={16} />}
          </button>
        </span>
        {isSignup && (
          <span className="ui-hint" id="auth-pw-hint">
            At least 8 characters.
          </span>
        )}
      </div>

      <button className="ui-btn primary lg block" type="submit" disabled={pending}>
        {pending ? (
          <>
            <span className="make-spinner" aria-hidden="true" /> {isSignup ? "Creating your account" : "Signing in"}
          </>
        ) : isSignup ? (
          "Create account"
        ) : (
          "Sign in"
        )}
      </button>

      <p className="auth-alt">
        {isSignup ? (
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
