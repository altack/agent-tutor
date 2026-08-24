import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { SiteHeader } from "@/components/chrome/site-header";

/**
 * Studio. Named Studio everywhere, including the route, the nav, and the
 * document title - it is a product, not an admin area.
 */
export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  if (!(await getUser())) redirect("/login");
  return (
    <div className="shell studio">
      <SiteHeader showSearch={false} />
      <main id="main">{children}</main>
    </div>
  );
}
