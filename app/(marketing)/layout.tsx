import Link from "next/link";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/auth";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";

/**
 * The public pages share the app's frame: a white sheet on the warm canvas,
 * so the step from reading about it to using it is not a change of product.
 */
export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  return (
    <div className="mk">
      <div className="mk-frame">
        <header className="mk-nav">
          <Link href="/" className="mk-brand" aria-label="AgentTutor home">
            <BrandMark />
          </Link>
          <nav className="mk-links" aria-label="Main">
            <Link href="/courses">Explore</Link>
            <Link href="/how-it-works">How it works</Link>
          </nav>
          <div className="mk-cta">
            <ThemeToggle />
            {user ? (
              <Link href="/dashboard" className="ui-btn primary">
                Open the app <ArrowRightIcon size={15} weight="bold" />
              </Link>
            ) : (
              <>
                <Link href="/login" className="ui-btn ghost">
                  Sign in
                </Link>
                <Link href="/login?mode=signup" className="ui-btn primary">
                  Get started
                </Link>
              </>
            )}
          </div>
        </header>

        <main id="main" className="mk-main">
          {children}
        </main>

        <footer className="mk-foot">
          <BrandMark size={24} />
          <nav aria-label="Footer">
            <Link href="/courses">Explore</Link>
            <Link href="/how-it-works">How it works</Link>
            <Link href={user ? "/create" : "/login?mode=signup"}>Build a course</Link>
          </nav>
          <p>Lessons are written only from the material each course was built on.</p>
        </footer>
      </div>
    </div>
  );
}
