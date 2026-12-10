/**
 * Session-cookie auth (§15.4).
 *
 * `HttpOnly`, `Secure`, `SameSite=Lax`. HttpOnly is what keeps the widget
 * threat model honest: a model-authored widget runs script in the learner's
 * browser, and the only reason that cannot lift the session is that no script
 * can read this cookie. The island subtree carries no token of its own.
 *
 * OAuth is Phase 1. The table and the cookie shape are already the ones OAuth
 * will use — only the credential check changes.
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { and, eq, gt, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { authSessions, users } from "@/lib/db/schema";
import type { User } from "@/lib/db/schema";

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

export const COOKIE_NAME = "at_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class UnauthorizedError extends Error {
  constructor() {
    super("not authenticated");
    this.name = "UnauthorizedError";
  }
}

// --- Passwords --------------------------------------------------------------

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  stored: string | null,
): Promise<boolean> {
  if (!stored) return false;
  const [saltHex, keyHex] = stored.split(":");
  if (!saltHex || !keyHex) return false;
  const key = await scryptAsync(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(keyHex, "hex");
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// --- Sessions ---------------------------------------------------------------

/** Only the hash is stored, so a database read cannot be replayed as a login. */
const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export async function createAuthSession(
  userId: string,
  userAgent?: string | null,
): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(authSessions).values({
    tokenHash: hashToken(token),
    userId,
    userAgent: userAgent ?? null,
    expiresAt,
  });

  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  // Opportunistic sweep. Cheap, and it keeps the table from becoming a log.
  // .catch() runs it: a Drizzle query left un-awaited is never sent.
  db.delete(authSessions)
    .where(lt(authSessions.expiresAt, new Date()))
    .catch(() => undefined);
}

export async function destroyAuthSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (token) {
    await db.delete(authSessions).where(eq(authSessions.tokenHash, hashToken(token)));
  }
  store.delete(COOKIE_NAME);
}

/** Current user, or null. Never throws — safe in a layout. */
export async function getUser(): Promise<User | null> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return null;

  const row = await db
    .select({ user: users })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(
      and(
        eq(authSessions.tokenHash, hashToken(token)),
        gt(authSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return row[0]?.user ?? null;
}

/**
 * Re-derive the user server-side. Every Server Action and route handler calls
 * this; none of them accept a `learnerId` argument. A Server Action is a public
 * endpoint and its argument list is attacker-controlled (§13.3).
 */
export async function requireUser(): Promise<User> {
  const user = await getUser();
  if (!user) throw new UnauthorizedError();
  return user;
}
