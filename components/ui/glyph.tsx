import {
  BookOpenTextIcon,
  ChartLineUpIcon,
  CodeIcon,
  DatabaseIcon,
  FlaskIcon,
  MathOperationsIcon,
  PaletteIcon,
  ShieldCheckIcon,
  StackIcon,
  TranslateIcon,
} from "@phosphor-icons/react/dist/ssr";
import type { Glyph } from "@/lib/ui/course-theme";

const ICON = {
  code: CodeIcon,
  data: DatabaseIcon,
  design: PaletteIcon,
  language: TranslateIcon,
  math: MathOperationsIcon,
  science: FlaskIcon,
  security: ShieldCheckIcon,
  business: ChartLineUpIcon,
  book: BookOpenTextIcon,
  layers: StackIcon,
} satisfies Record<Glyph, unknown>;

/** A course's glyph in its round white chip. */
export function CourseGlyph({
  glyph,
  size = "md",
  className = "",
}: {
  glyph: Glyph;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const Icon = ICON[glyph];
  const px = size === "sm" ? 16 : size === "lg" ? 24 : 19;
  return (
    <span className={`ui-chip-icon ${size === "md" ? "" : size} ${className}`} aria-hidden="true">
      <Icon size={px} weight="bold" />
    </span>
  );
}
