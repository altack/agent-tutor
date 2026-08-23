import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { TopBar } from "@/components/top-bar";

export default async function CreatorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getUser();
  if (!user) redirect("/login");
  return (
    <>
      <TopBar variant="creator" />
      <main className="wrap">{children}</main>
    </>
  );
}
