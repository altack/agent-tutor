import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { AppShell } from "@/components/shell/app-shell";

/**
 * Studio. Named Studio everywhere, including the route, the nav, and the
 * document title - it is a product, not an admin area. It lives in the same
 * frame as everything else, so going from learning to building is one click.
 */
export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  if (!(await getUser())) redirect("/login");
  return <AppShell>{children}</AppShell>;
}
