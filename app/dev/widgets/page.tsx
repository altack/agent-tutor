import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WidgetGallery } from "@/components/dev/widget-gallery";
import { WIDGET_RECIPES } from "@/lib/tutor/recipes";

export const metadata: Metadata = { title: "Widget recipes" };

/** The widget recipes, mounted. A development aid: absent from production. */
export default function WidgetsPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <WidgetGallery recipes={WIDGET_RECIPES} />;
}
