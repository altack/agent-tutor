import { AppShell } from "@/components/shell/app-shell";

/**
 * The catalogue and course pages. They are public, but they live inside the
 * app frame for everyone: a signed-in learner keeps their sidebar, and a
 * visitor gets the same frame with a shorter nav and a way in.
 */
export default function BrowseLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
