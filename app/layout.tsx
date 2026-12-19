import type { Metadata } from "next";
import "./globals.css";
import FontSwitcher from "./FontSwitcher";

export const metadata: Metadata = {
  title: "Design Skills Playground",
  description: "See how Claude design skills change the output. Toggle skills, generate, compare side by side.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* TEMPORARY font trial: remove with FontSwitcher */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap"
        />
      </head>
      <body>
        {children}
        <FontSwitcher />
      </body>
    </html>
  );
}
