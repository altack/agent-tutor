import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";

/**
 * Auth guard only. The two surfaces below want different chrome: the learner
 * home takes the normal masthead and footer, the player takes the whole
 * viewport and supplies its own bar.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!(await getUser())) redirect("/login");
  return <>{children}</>;
}
