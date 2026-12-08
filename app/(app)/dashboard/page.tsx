import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { browseCourses, continueLearning, enrolledIds, ownDrafts } from "@/lib/discovery";
import { homeDetails } from "@/lib/discovery/home";
import { firstName } from "@/lib/ui/course-theme";
import { HomeView } from "@/components/home/home-view";

export const metadata: Metadata = { title: "Home" };

export default async function Dashboard() {
  const user = await requireUser();
  const [resume, enrolled, drafts] = await Promise.all([
    continueLearning(user.id, 6),
    enrolledIds(user.id),
    ownDrafts(user.id, 4),
  ]);
  const [details, recommended] = await Promise.all([
    homeDetails(user.id, resume),
    browseCourses({ limit: 6, excludeIds: enrolled }),
  ]);

  return (
    <HomeView
      firstName={firstName(user.name || user.email)}
      resume={resume}
      next={details.next}
      outlines={details.outlines}
      totals={details.totals}
      recommended={recommended}
      drafts={drafts}
    />
  );
}
