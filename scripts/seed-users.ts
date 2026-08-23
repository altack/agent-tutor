import { eq } from "drizzle-orm";
import { db } from "../lib/db";
import { users } from "../lib/db/schema";
import { hashPassword } from "../lib/auth";

/** The seed course needs an owner before it can be published. */
export async function ensureSeedUsers(creatorId: string): Promise<void> {
  const existing = await db.query.users.findFirst({
    where: eq(users.id, creatorId),
  });
  if (existing) return;

  await db.insert(users).values({
    id: creatorId,
    email: "creator@agenttutor.local",
    name: "AgentTutor",
    role: "creator",
    passwordHash: await hashPassword("agenttutor-dev"),
  });
}
