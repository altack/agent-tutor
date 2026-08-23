import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AgentTutor",
  description:
    "Bring your sources. Claude builds the course. Lessons are programs the agent writes, not documents it retrieves.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
