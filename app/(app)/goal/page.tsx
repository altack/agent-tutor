import { redirect } from "next/navigation";

/**
 * The old goal page. Matching and building now happen on one screen, /create,
 * which shows catalogue matches while the goal is still being typed.
 */
export default async function GoalPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const goal = (q ?? "").trim();
  redirect(goal ? `/create?goal=${encodeURIComponent(goal)}` : "/create");
}
