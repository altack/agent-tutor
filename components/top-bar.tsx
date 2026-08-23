import Link from "next/link";
import { getUser } from "@/lib/auth";
import { signOut } from "@/app/actions/auth";
import { NavLinks } from "@/components/nav-links";

export async function TopBar() {
  const user = await getUser();

  const links = [{ href: "/courses", label: "Browse" }];
  if (user) {
    links.push({ href: "/dashboard", label: "Learning" });
    links.push({ href: "/studio", label: "Studio" });
  }

  return (
    <header className="topbar">
      <Link href={user ? "/dashboard" : "/"} className="brand">
        <span className="mark">A</span>
        AgentTutor
      </Link>

      <NavLinks links={links} />

      <span className="spacer" />

      {user ? (
        <div className="row">
          <span className="xs faint" style={{ marginRight: 4 }}>
            {user.email}
          </span>
          <form action={signOut}>
            <button className="btn-sm btn-ghost" type="submit">
              Sign out
            </button>
          </form>
        </div>
      ) : (
        <div className="row">
          <Link href="/login" className="navlink">
            Sign in
          </Link>
          <Link href="/login?mode=signup" className="btn btn-sm btn-primary">
            Get started
          </Link>
        </div>
      )}
    </header>
  );
}
