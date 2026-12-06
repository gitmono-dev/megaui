// megaui:apps/next-app/app/[lang]/workspace/layout.tsx@0ff3a9d
//
// Diff vs upstream (GC-03 / WA-07):
// - MegaSettingsProvider persists workspace appearance preferences locally.
// - JetBrains Mono via next/font/google (local ttf was not in megaui tree).

import { JetBrains_Mono } from "next/font/google";
import type { CSSProperties, ReactNode } from "react";
import type { Metadata } from "next";
import { getTranslation, isValidLocale } from "@megaui/i18n";
import { MegaQueryProvider } from "@megaui/ui/query";

import { MegaSettingsProvider } from "@/lib/mega-settings/provider";
import { applySiteName, getSiteName } from "@/lib/site-name";

import { WorkspaceShellClient } from "./workspace-shell-client";

/** Always request-time so runtime `MEGA_SITE_NAME` updates workspace titles and shell branding. */
export const dynamic = "force-dynamic";

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mega-mono",
  display: "swap",
});

const workspaceFontStyle = {
  "--mega-font-mono": "var(--font-mega-mono)",
} as CSSProperties;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const locale = isValidLocale(lang) ? lang : "en";
  const t = getTranslation(locale);
  const siteName = getSiteName();
  return {
    title: applySiteName(t.workspace.metadata.title, siteName),
    description: applySiteName(t.workspace.metadata.description, siteName),
    keywords: applySiteName(t.workspace.metadata.keywords, siteName),
  };
}

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const siteName = getSiteName();
  return (
    <MegaQueryProvider>
      <MegaSettingsProvider
        className={jetbrainsMono.variable}
        style={{ ...workspaceFontStyle, height: "100dvh" }}
      >
        <WorkspaceShellClient siteName={siteName}>{children}</WorkspaceShellClient>
      </MegaSettingsProvider>
    </MegaQueryProvider>
  );
}
