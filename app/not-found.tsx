import Link from "next/link";
import { ArrowLeftIcon, CompassIcon } from "@phosphor-icons/react/dist/ssr";
import { CourseArt } from "@/components/ui/course-art";
import { BrandMark } from "@/components/ui/brand-mark";

export default function NotFound() {
  return (
    <main id="main" className="nf">
      <Link href="/" className="nf-brand" aria-label="AgentTutor home">
        <BrandMark />
      </Link>
      <section className="nf-card tone-lav">
        <CourseArt shape="clover" className="nf-art a" />
        <CourseArt shape="burst" className="nf-art b" />
        <p className="nf-code">404</p>
        <h1>Nothing lives at this address</h1>
        <p>The link may be old, or the course may have been unpublished or renamed.</p>
        <div className="nf-actions">
          <Link href="/courses" className="ui-btn primary">
            <CompassIcon size={16} /> Explore courses
          </Link>
          <Link href="/dashboard" className="ui-btn outline">
            <ArrowLeftIcon size={16} /> Back home
          </Link>
        </div>
      </section>
    </main>
  );
}
