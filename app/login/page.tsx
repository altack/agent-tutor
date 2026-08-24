import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getUser } from "@/lib/auth";
import { AuthForm } from "@/components/auth-form";
import { BrandMark } from "@/components/ui/brand-mark";
import { Cover } from "@/components/ui/cover";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  if (await getUser()) redirect("/dashboard");
  const { mode } = await searchParams;
  const isSignup = mode === "signup";

  return (
    <div
      style={{
        minHeight: "100dvh",
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
      }}
      className="auth-split"
    >
      <div
        style={{
          display: "grid",
          alignContent: "center",
          justifyItems: "start",
          padding: "var(--s7) var(--s6)",
          maxWidth: 460,
          width: "100%",
          justifySelf: "end",
        }}
      >
        <Link href="/" className="brand" style={{ marginBottom: "var(--s7)" }}>
          <BrandMark className="brand-mark" />
          AgentTutor
        </Link>
        <main id="main" style={{ width: "100%" }}>
          <AuthForm mode={isSignup ? "signup" : "signin"} />
        </main>
      </div>

      {/* Right half carries the artwork rather than a testimonial nobody said. */}
      <aside
        className="masthead-desktop-only"
        style={{
          position: "relative",
          borderLeft: "1px solid var(--line)",
          background: "var(--surface-2)",
          display: "grid",
          alignContent: "center",
          gap: "var(--s6)",
          padding: "var(--s8) var(--s7)",
        }}
      >
        <div style={{ maxWidth: 460 }}>
          <Cover seed="agenttutor-auth" subject="learning curriculum design" shape="wide" />
        </div>
        <p className="display-m" style={{ maxWidth: "17ch" }}>
          Courses written from what you know to be true.
        </p>
        <p className="lede" style={{ maxWidth: "42ch" }}>
          Every lesson traces back to material somebody brought. Where the
          sources are silent, the course says so instead of guessing.
        </p>
      </aside>
    </div>
  );
}
