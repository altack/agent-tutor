import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { TopBar } from "@/components/top-bar";
import { AuthForm } from "@/components/auth-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  if (await getUser()) redirect("/dashboard");
  const { mode } = await searchParams;

  return (
    <>
      <TopBar />
      <main className="wrap" style={{ maxWidth: 420 }}>
        <AuthForm mode={mode === "signup" ? "signup" : "signin"} />
      </main>
    </>
  );
}
