import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { TopBar } from "@/components/top-bar";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!(await getUser())) redirect("/login");
  return (
    <>
      <TopBar />
      {children}
    </>
  );
}
