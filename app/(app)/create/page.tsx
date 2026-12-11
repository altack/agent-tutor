import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { CreateFlow } from "@/components/create/create-flow";

export const metadata: Metadata = { title: "New course" };

/**
 * Making a course: one screen, three steps, and the course taking shape
 * beside them. `?goal=` arrives from the home page's start card and ideas.
 */
export default async function CreatePage({ searchParams }: { searchParams: Promise<{ goal?: string }> }) {
  await requireUser();
  const { goal } = await searchParams;
  return <CreateFlow initialGoal={(goal ?? "").slice(0, 5_000)} />;
}
