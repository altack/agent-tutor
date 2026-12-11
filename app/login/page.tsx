import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/auth";
import { AuthForm } from "@/components/auth-form";
import { BrandMark } from "@/components/ui/brand-mark";
import {
  BadgeSticker,
  BookSticker,
  BubbleSticker,
  BulbSticker,
  PixelSky,
  SparkSticker,
  STICKER,
  StarSticker,
} from "@/components/marketing/stickers";
import { StickerField } from "@/components/marketing/sticker-field";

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
        <aside className="auth-side" aria-hidden="true">
          <PixelSky cols={30} rows={34} seed={5} clear={{ x: 15, y: 25, rx: 13, ry: 7, keep: 0.34 }} threshold={0.48} />
          <StickerField
            className="auth-field"
            items={[
              { id: "badge", x: 8, y: 6, size: 150, rotate: -9, node: <BadgeSticker /> },
              { id: "bulb", x: 58, y: 2, size: 138, rotate: 10, node: <BulbSticker /> },
              { id: "book", x: 30, y: 40, size: 168, rotate: -4, node: <BookSticker /> },
              { id: "bubble", x: 66, y: 50, size: 128, rotate: 8, node: <BubbleSticker /> },
              { id: "star", x: 6, y: 58, size: 104, rotate: -12, node: <StarSticker /> },
              { id: "spark", x: 48, y: 26, size: 36, rotate: 0, node: <SparkSticker color={STICKER.pink} /> },
            ]}
          />
          <blockquote>
            <p>
              Your <em>curiosity</em>. Your course.
            </p>
            <span>Built from sources you trust. If they don&apos;t cover it, the course says so.</span>
          </blockquote>
        </aside>
      </div>
    </div>
  );
}
