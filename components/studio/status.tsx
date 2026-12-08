import {
  CircleNotchIcon,
  HammerIcon,
  PlusIcon,
  RocketLaunchIcon,
  SealCheckIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react/dist/ssr";

/** What a course's state is made of, as every Studio surface reads it. */
export interface CourseState {
  id: string;
  sources: number;
  version: string | null;
  published: boolean;
  /** Latest build job's status, if there has been one. */
  job?: string | null;
}

export type Stage = "building" | "failed" | "published" | "built" | "draft";

export function stageOf(s: CourseState): Stage {
  if (s.job === "queued" || s.job === "running") return "building";
  if (s.job === "failed" && !s.version) return "failed";
  if (s.published) return "published";
  if (s.version) return "built";
  return "draft";
}

const STAGE: Record<Stage, { label: string; cls: string }> = {
  building: { label: "Building", cls: "tone-lav dot cs-pulse" },
  failed: { label: "Build failed", cls: "bad dot" },
  published: { label: "Published", cls: "ok dot" },
  built: { label: "Built, not published", cls: "warn dot" },
  draft: { label: "Draft", cls: "dot" },
};

export function StatusBadge({ state, lg = false }: { state: CourseState; lg?: boolean }) {
  const st = STAGE[stageOf(state)];
  return <span className={`ui-badge ${st.cls} ${lg ? "lg" : ""}`}>{st.label}</span>;
}

export interface NextStep {
  label: string;
  why: string;
  href: string;
  icon: React.ComponentType<{ size?: number; weight?: "bold" | "fill" | "regular" }>;
  urgent?: boolean;
}

/** The one thing worth doing next, so no page has to make the creator guess. */
export function nextStep(s: CourseState): NextStep {
  const base = `/studio/${s.id}`;
  const stage = stageOf(s);
  if (stage === "building")
    return { label: "Watch the build", why: "It is being written now.", href: `/build/${s.id}`, icon: CircleNotchIcon };
  if (s.job === "failed")
    return {
      label: "See why the build failed",
      why: "The last build stopped. The log says where.",
      href: `/build/${s.id}`,
      icon: WarningCircleIcon,
      urgent: true,
    };
  if (s.sources === 0)
    return {
      label: "Add source material",
      why: "There is nothing to build from yet.",
      href: `${base}/sources`,
      icon: PlusIcon,
      urgent: true,
    };
  if (!s.version)
    return { label: "Build the course", why: "Sources are in. Nothing is written yet.", href: `${base}/sources#build`, icon: HammerIcon };
  if (!s.published)
    return { label: "Publish it", why: "Built, but nobody can find it yet.", href: `${base}/publish`, icon: RocketLaunchIcon };
  return { label: "Review and improve", why: "Live. Check what the reviewer flagged.", href: `${base}/review`, icon: SealCheckIcon };
}
