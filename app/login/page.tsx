import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/auth";
import { AuthForm } from "@/components/auth-form";
import { BrandMark } from "@/components/ui/brand-mark";
import { HeroScene } from "@/components/marketing/art";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  if (await getUser()) redirect("/dashboard");
  const { mode } = await searchParams;
  const isSignup = mode === "signup";

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-main">
          <div className="auth-top">
            <Link href="/" aria-label="AgentTutor home">
              <BrandMark />
            </Link>
            <Link href="/" className="ui-btn ghost sm">
              <ArrowLeftIcon size={14} /> Back
            </Link>
          </div>
          <main id="main">
            <AuthForm mode={isSignup ? "signup" : "signin"} />
          </main>
          <p className="auth-legal">Your progress, notes and courses stay with your account.</p>
        </div>

        {/* The artwork, not a testimonial nobody said. */}
        <aside className="auth-side tone-lav" aria-hidden="true">
          <HeroScene />
          <blockquote>
            <p>Courses written from what you know to be true.</p>
            <span>Where your sources are silent, the course says so instead of guessing.</span>
          </blockquote>
        </aside>
      </div>
    </div>
  );
}
