"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { courses, enrollments } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth";
import { getOrCreateProgress } from "@/lib/progress";

const CourseId = z.uuid();

export async function enroll(courseId: string): Promise<void> {
  const learner = await requireUser();
  const id = CourseId.parse(courseId);

  const course = await db.query.courses.findFirst({
    where: and(eq(courses.id, id), eq(courses.published, true)),
  });
  if (!course) throw new Error("course not found");

  await db
    .insert(enrollments)
    .values({ learnerId: learner.id, courseId: id })
    .onConflictDoNothing();

  await getOrCreateProgress(learner.id, id);

  revalidatePath("/dashboard");
  redirect(`/learn/${id}`);
}

export async function drop(courseId: string): Promise<void> {
  const learner = await requireUser();
  const id = CourseId.parse(courseId);

  // Ownership is a query predicate, not a fetch followed by an `if`.
  await db
    .update(enrollments)
    .set({ status: "dropped" })
    .where(and(eq(enrollments.learnerId, learner.id), eq(enrollments.courseId, id)));

  revalidatePath("/dashboard");
}
