import { TopBar } from "@/components/top-bar";

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <TopBar />
      <main className="wrap">{children}</main>
    </>
  );
}
