import Link from "next/link";
import { getUser } from "@/lib/auth";
import { signOut } from "@/app/actions/auth";

export async function TopBar({ variant }: { variant?: "creator" }) {
  const user = await getUser();

  return (
    <header className="topbar">
      <Link href="/" className="brand">
        AgentTutor
      </Link>
      <Link href="/courses" className="small muted">
        Browse
      </Link>
      {user && (
        <Link href="/dashboard" className="small muted">
          Dashboard
        </Link>
      )}
      {user && (
        <Link href="/studio" className="small muted">
          {variant === "creator" ? "My courses" : "Create"}
        </Link>
      )}
      <span className="spacer" />
      {user ? (
        <>
          <span className="small muted">{user.email}</span>
          <form action={signOut}>
            <button className="small" type="submit">
              Sign out
            </button>
          </form>
        </>
      ) : (
        <Link href="/login" className="button small">
          Sign in
        </Link>
      )}
    </header>
  );
}
