/**
 * Create a demo learner and enrol them in the seed course, so `pnpm dev` lands
 * on something you can actually click through.
 *
 * Usage:  pnpm seed:db
 */
import { eq } from "drizzle-orm";
import { db } from "../lib/db";
import { courses, enrollments, users } from "../lib/db/schema";
import { hashPassword } from "../lib/auth";
import { getOrCreateProgress } from "../lib/progress";

const LEARNER_ID = "33333333-3333-4333-8333-333333333333";
const EMAIL = "learner@agenttutor.local";
const PASSWORD = "agenttutor-dev";

async function main(): Promise<void> {
  const existing = await db.query.users.findFirst({ where: eq(users.id, LEARNER_ID) });
  if (!existing) {
    await db.insert(users).values({
      id: LEARNER_ID,
      email: EMAIL,
      name: "Demo Learner",
      passwordHash: await hashPassword(PASSWORD),
    });
  }

  const published = await db.query.courses.findMany({
    where: eq(courses.published, true),
  });

  if (published.length === 0) {
    console.log("no published courses yet — build one in Create, then re-run this");
    return;
  }

  for (const course of published) {
    await db
      .insert(enrollments)
      .values({ learnerId: LEARNER_ID, courseId: course.id })
      .onConflictDoNothing();
    await getOrCreateProgress(LEARNER_ID, course.id);
    console.log(`enrolled demo learner in "${course.name}"`);
  }

  console.log(`\nsign in at /login\n  ${EMAIL}\n  ${PASSWORD}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
