"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { buildJobs, courses, users } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { IngestError, ingestFile, ingestUrl } from "@/lib/course/ingest";
import { freeSlug } from "@/lib/course/owner";
import { DuplicateSource, storeSource } from "@/lib/course/store-source";
import { matchCourses } from "@/lib/discovery/match";
import type { CourseCard } from "@/lib/discovery";

/**
 * The learner's goal, turned into a build.
 *
 * The clarifying answers become the builder's `instructions`, not source
 * material. That distinction is the whole point: instructions steer how the
 * curriculum is shaped, sources are the only thing lessons may be written
 * from. Mixing them would let a goal statement become course content, which is
 * exactly the invention the builder prompts refuse.
 *
 * At least one source is required, and the UI says so plainly rather than
 * quietly producing a thin course from a sentence.
 */

export type GoalState = { error: string | null };

const LEVEL = z.enum(["new", "some", "experienced"]);
const PACE = z.enum(["weekend", "weeks", "ongoing"]);

const Input = z.object({
  goal: z.string().min(12).max(600),
  level: LEVEL,
  pace: PACE,
  outcome: z.string().max(400).optional(),
  text: z.string().max(2_000_000).optional(),
  textTitle: z.string().max(200).optional(),
  url: z.string().max(2_000).optional(),
  /** Record audio for every chapter once the course is published. */
  narrate: z.literal("on").optional(),
});

const LEVEL_LINE: Record<z.infer<typeof LEVEL>, string> = {
  new: "The learner is new to this subject. Do not assume prior vocabulary; define terms the first time they appear.",
  some: "The learner has some experience and wants the gaps filled. Move quickly through basics.",
  experienced:
    "The learner is experienced elsewhere and wants this specific material. Skip introductory framing entirely.",
};

const PACE_LINE: Record<z.infer<typeof PACE>, string> = {
  weekend: "Keep it short enough to finish in a weekend. Prefer fewer, denser lessons.",
  weeks: "Aim for a few weeks of steady study.",
  ongoing: "Depth matters more than length. Cover the material thoroughly.",
};

/** A placeholder title. The builder renames the course from its own plan on
 *  publish, so this only has to be recognisable in the meantime. */
function workingTitle(goal: string): string {
  const clean = goal.replace(/\s+/g, " ").trim().replace(/^(teach me|help me|i want to)\s+/i, "");
  const short = clean.length > 58 ? `${clean.slice(0, 58).trimEnd()}...` : clean;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

/** Close matches already in the catalogue, shown while the goal is typed. */
export async function matchGoal(goal: string): Promise<CourseCard[]> {
  await requireUser();
  const clean = String(goal ?? "").slice(0, 600).trim();
  if (clean.length < 8) return [];
  return matchCourses(clean, 3);
}

export async function createFromGoal(_prev: GoalState, form: FormData): Promise<GoalState> {
  const user = await requireUser();

  const parsed = Input.safeParse({
    goal: form.get("goal"),
    level: form.get("level"),
    pace: form.get("pace"),
    narrate: form.get("narrate") || undefined,
    outcome: form.get("outcome") ?? undefined,
    text: form.get("text") ?? undefined,
    textTitle: form.get("textTitle") ?? undefined,
    url: form.get("url") ?? undefined,
  });
  if (!parsed.success) {
    return { error: "Write your goal in a sentence, then pick a level and a pace." };
  }

  const { goal, level, pace, outcome } = parsed.data;
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const pastedText = (parsed.data.text ?? "").trim();
  const url = (parsed.data.url ?? "").trim();

  if (pastedText.length < 20 && !url && files.length === 0) {
    return {
      error:
        "Add at least one source. The course only learns from what you give it.",
    };
  }

  const title = workingTitle(goal);
  const slug = await freeSlug(title);
  if (!slug) return { error: "That name is taken. Try rewording your goal." };

  if (user.role === "learner") {
    await db.update(users).set({ role: "creator" }).where(eq(users.id, user.id));
  }

  const [course] = await db
    .insert(courses)
    .values({
      slug,
      name: title,
      description: goal.slice(0, 600),
      difficulty: level === "new" ? "beginner" : level === "some" ? "intermediate" : "advanced",
      creatorId: user.id,
      published: false,
    })
    .returning();
  if (!course) return { error: "Couldn't start that course. Try again." };

  // Sources. Every failure is reported rather than swallowed, because a build
  // that runs on half the material a learner supplied is worse than one that
  // refuses to start.
  const problems: string[] = [];
  let stored = 0;

  if (pastedText.length >= 20) {
    await storeSource(course, {
      title: (parsed.data.textTitle ?? "Pasted notes").slice(0, 200) || "Pasted notes",
      text: pastedText,
      type: "text",
    });
    stored++;
  }

  if (url) {
    try {
      const fetched = await ingestUrl(url);
      await storeSource(course, {
        title: `${fetched.title} (${new URL(fetched.finalUrl).hostname})`,
        text: fetched.text,
        type: fetched.type,
        images: fetched.images,
      });
      stored++;
    } catch (err) {
      problems.push(
        err instanceof DuplicateSource
          ? `That page is ${err.message}.`
          : err instanceof IngestError
            ? err.message
            : "Couldn't fetch that page.",
      );
    }
  }

  for (const file of files) {
    try {
      const ingested = await ingestFile(file);
      await storeSource(course, {
        title: ingested.title,
        text: ingested.text,
        type: ingested.type,
        images: ingested.images,
      });
      stored++;
    } catch (err) {
      const why =
        err instanceof DuplicateSource
          ? err.message
          : err instanceof IngestError
            ? err.message
            : "couldn't be read";
      problems.push(`${file.name}: ${why}`);
    }
  }

  if (stored === 0) {
    // Nothing usable landed. Remove the empty shell rather than leaving a
    // sourceless course behind.
    await db.delete(courses).where(eq(courses.id, course.id));
    return { error: problems.join(" ") || "We couldn't read any of those sources." };
  }

  const instructions = [
    `The learner asked for this: "${goal}"`,
    outcome ? `They said success looks like: "${outcome}"` : null,
    LEVEL_LINE[level],
    PACE_LINE[pace],
    "Shape the curriculum around that goal. Use only the supplied sources for content.",
  ]
    .filter(Boolean)
    .join("\n");

  await db.insert(buildJobs).values({
    courseId: course.id,
    requestedBy: user.id,
    instructions: instructions.slice(0, 2_000),
    narrate: parsed.data.narrate === "on",
  });

  revalidatePath("/dashboard");
  redirect(`/build/${course.id}`);
}
