import type { SupportedLocale } from "@megaui/i18n";

import { BotsPanel } from "./bots-panel";

export default async function SystemAdminBotsPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const locale: SupportedLocale = lang === "zh-CN" ? "zh-CN" : "en";
  return <BotsPanel locale={locale} />;
}
