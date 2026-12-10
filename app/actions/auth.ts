"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import {
  createAuthSession,
  destroyAuthSession,
  hashPassword,
  verifyPassword,
} from "@/lib/auth";

const Credentials = z.object({
  email: z.email().max(255),
  password: z.string().min(8).max(200),
  name: z.string().min(1).max(255).optional(),
});

export type AuthState = { error: string | null };

export async function signUp(
  _prev: AuthState,
  form: FormData,
): Promise<AuthState> {
  const parsed = Credentials.safeParse({
    email: form.get("email"),
    password: form.get("password"),
    name: form.get("name"),
  });
  if (!parsed.success) return { error: "Enter a valid email and a password of at least 8 characters." };

  const { email, password, name } = parsed.data;
  const existing = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (existing) return { error: "That email already has an account. Sign in instead." };

  const [user] = await db
    .insert(users)
    .values({
      email,
      name: name ?? email.split("@")[0]!,
      passwordHash: await hashPassword(password),
    })
    .returning();

  if (!user) return { error: "We couldn't create your account. Try again." };

  const ua = (await headers()).get("user-agent");
  await createAuthSession(user.id, ua);
  redirect("/dashboard");
}

export async function signIn(
  _prev: AuthState,
  form: FormData,
): Promise<AuthState> {
  const parsed = Credentials.omit({ name: true }).safeParse({
    email: form.get("email"),
    password: form.get("password"),
  });
  if (!parsed.success) return { error: "Enter a valid email and password." };

  const user = await db.query.users.findFirst({
    where: eq(users.email, parsed.data.email),
  });

  // Same message for "no such user" and "wrong password" — the difference is
  // an account-enumeration oracle.
  if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
    return { error: "Wrong email or password." };
  }

  const ua = (await headers()).get("user-agent");
  await createAuthSession(user.id, ua);
  redirect("/dashboard");
}

export async function signOut(): Promise<void> {
  await destroyAuthSession();
  redirect("/");
}
