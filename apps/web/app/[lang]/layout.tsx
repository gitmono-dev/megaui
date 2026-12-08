// megaui-only: root layout for every `/{lang}/...` route.
//
// Rejects unknown locale segments with a 404, renders the `<html lang>` shell,
// and installs the blocking theme script. Metadata comes from the dictionary's
// `home.metadata` entry.
import { getTranslation, isValidLocale } from "@megaui/i18n";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ThemeScript } from "@/components/theme-script";
import { i18n } from "@/lib/i18n-config";
import { applySiteName, getSiteName } from "@/lib/site-name";
import { SiteNameProvider } from "@/lib/site-name-context";

type LangParams = { params: Promise<{ lang: string }> };

/** Always request-time so runtime `MEGA_SITE_NAME` updates titles and brand copy in prebuilt images. */
export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return i18n.locales.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LangParams): Promise<Metadata> {
  const { lang } = await params;
  const siteName = getSiteName();
  if (!isValidLocale(lang)) return { title: siteName };

  const { title, description } = getTranslation(lang).home.metadata;
  return { title: applySiteName(title, siteName), description: applySiteName(description, siteName) };
}

export default async function LangLayout({ children, params }: LangParams & { children: ReactNode }) {
  const { lang } = await params;
  if (!isValidLocale(lang)) notFound();
  const siteName = getSiteName();

  return (
    <html lang={lang} data-collab-url={process.env.MEGA_COLLAB_BROWSER_URL || undefined} suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className={`${GeistSans.className} antialiased`}>
        <SiteNameProvider siteName={siteName}>{children}</SiteNameProvider>
      </body>
    </html>
  );
}
