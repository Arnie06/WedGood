import type { Metadata, Viewport } from "next";
import { EB_Garamond, Manrope } from "next/font/google";
import type { ReactNode } from "react";
import { ThemeRestore } from "@/components/theme/theme-restore";
import { THEME_SCRIPT } from "@/domain/display/theme";
import { parsePublicEnv } from "@/lib/env";
import "./globals.css";

const env = parsePublicEnv(process.env);

// Self-hosted by next/font at build time; browsers never contact Google.
const serif = EB_Garamond({ subsets: ["latin"], variable: "--font-eb-garamond", display: "swap" });
const sans = Manrope({ subsets: ["latin"], variable: "--font-manrope", display: "swap" });

export const metadata: Metadata = {
  metadataBase: env.appUrl,
  title: { default: "Wedding Workspace", template: "%s · Wedding Workspace" },
  description: "Discover, compare and bring every detail of your wedding together.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbf9f6" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1917" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // The theme script sets data-theme before React hydrates (ADR-041), so the attribute differs.
    <html lang="en" className={`${serif.variable} ${sans.variable}`} suppressHydrationWarning>
      <head>
        {/*
          Runs while the HTML is parsed, before first paint. Next's pattern: "text/plain" on the
          client so React does not warn about rendering a script it would never run.
        */}
        <script
          type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
        />
      </head>
      <body className="min-h-dvh antialiased">
        <a
          href="#main"
          className="sr-only rounded-control bg-action-emphasis px-4 py-3 font-semibold text-on-action-emphasis focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
        >
          Skip to main content
        </a>
        <ThemeRestore />
        {children}
      </body>
    </html>
  );
}
