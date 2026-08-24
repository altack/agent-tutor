import Link from "next/link";
import { BrandMark } from "@/components/ui/brand-mark";

const COLUMNS: { heading: string; links: { href: string; label: string }[] }[] = [
  {
    heading: "Learn",
    links: [
      { href: "/courses", label: "All courses" },
      { href: "/dashboard", label: "Your learning" },
      { href: "/courses?sort=new", label: "Recently added" },
    ],
  },
  {
    heading: "Create",
    links: [
      { href: "/studio", label: "Studio" },
      { href: "/studio/new", label: "Start a course" },
    ],
  },
  {
    heading: "About",
    links: [
      { href: "/how-it-works", label: "How it works" },
      { href: "/login", label: "Sign in" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="page">
        <div className="footer-grid">
          <div className="footer-col">
            <Link href="/" className="brand" style={{ marginBottom: 6 }}>
              <BrandMark className="brand-mark" />
              AgentTutor
            </Link>
            <p className="small dim" style={{ maxWidth: "34ch" }}>
              Courses assembled from real source material, then taught one
              concept at a time by a tutor that adapts to what you actually do.
            </p>
          </div>

          {COLUMNS.map((col) => (
            <div className="footer-col" key={col.heading}>
              <h3>{col.heading}</h3>
              {col.links.map((l) => (
                <Link key={l.href + l.label} href={l.href}>
                  {l.label}
                </Link>
              ))}
            </div>
          ))}
        </div>

        <div className="footer-base">
          <span>AgentTutor</span>
          <span className="spacer" />
          <span>Lessons are written from your sources, not invented.</span>
        </div>
      </div>
    </footer>
  );
}
