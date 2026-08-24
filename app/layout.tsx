import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./styles/chrome.css";
import "./styles/learner.css";
import "./styles/player.css";
import "./styles/studio.css";
import { THEME_BOOTSTRAP } from "@/components/ui/theme-toggle";

export const metadata: Metadata = {
  title: {
    default: "AgentTutor",
    template: "%s · AgentTutor",
  },
  description:
    "Describe what you want to learn and get a course built from real source material, then taught one concept at a time by a tutor that adapts to what you do.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbfaf8" },
    { media: "(prefers-color-scheme: dark)", color: "#100f0d" },
  ],
  // The player uses 100dvh panes; letting the page itself zoom-scroll on top of
  // that makes the composer jump when the keyboard opens.
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Before first paint, so a dark-mode reader never sees a white flash. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
        <link
          rel="preload"
          href="/fonts/instrument-sans.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/bricolage-grotesque.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
