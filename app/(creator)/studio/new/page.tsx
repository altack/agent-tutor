import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/ssr";
import { requireUser } from "@/lib/auth";
import { NewCourseForm } from "@/components/studio/new-course-form";
import { WizardSteps, STEPS } from "@/components/studio/wizard-steps";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "New course" };

export default async function NewCoursePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  await requireUser();
  const { from } = await searchParams;

  return (
    <div className="page page-narrow wizard" style={{ maxWidth: 1040 }}>
      <div className="wizard-steps">
        <WizardSteps current={0} reached={0} />
      </div>

      <div className="wizard-panel">
        <Link href="/studio" className="btn btn-quiet btn-sm" style={{ justifySelf: "start" }}>
          <ArrowLeftIcon size={14} />
          Studio
        </Link>

        <div className="stack-3">
          <h2>{STEPS[0]?.title}</h2>
          <p className="lede">
            Two sentences is enough to start. Everything here can change later,
            and none of it is generated until you bring material.
          </p>
        </div>

        <NewCourseForm from={from} />
      </div>
    </div>
  );
}
