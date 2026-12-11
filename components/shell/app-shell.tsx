import { getUser } from "@/lib/auth";
import { recentNotices } from "@/lib/notifications";
import { audioActivity } from "@/lib/course/audio-status";
import { Sidebar } from "./sidebar";

/**
 * The signed-in app: a white frame floating on the warm canvas, a sidebar on
 * the left, the page on the right. Pages own everything inside `main`,
 * including any detail column of their own.
 */
export async function AppShell({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  const [notices, activity] = user
    ? await Promise.all([recentNotices(user.id), audioActivity(user.id)])
    : [[], []];

  return (
    <div className="app">
      <div className="app-frame">
        <Sidebar
          user={user ? { name: user.name || user.email, email: user.email, role: user.role } : null}
          notices={notices}
          activity={activity}
        />
        <main id="main" className="app-main">
          {children}
        </main>
      </div>
    </div>
  );
}
