import { getUser } from "@/lib/auth";
import { recentNotices } from "@/lib/notifications";
import { Masthead } from "@/components/chrome/masthead";

/**
 * Server half of the masthead: reads the session and the notice feed, then
 * hands plain data to the client island. Keeping the query here means the
 * interactive shell never has to fetch on mount.
 */
export async function SiteHeader({ showSearch = true }: { showSearch?: boolean }) {
  const user = await getUser();
  const notices = user ? await recentNotices(user.id) : [];

  return (
    <Masthead
      user={user ? { email: user.email, name: user.name } : null}
      notices={notices}
      showSearch={showSearch}
    />
  );
}
