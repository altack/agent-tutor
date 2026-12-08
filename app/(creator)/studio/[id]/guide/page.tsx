import { redirect } from "next/navigation";

/** The old guided setup. Create does that job now; its links land on Sources. */
export default async function GuidePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/studio/${id}/sources`);
}
