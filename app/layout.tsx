import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Design Skills Playground",
  description: "See how Claude design skills change the output. Toggle skills, generate, compare side by side.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
