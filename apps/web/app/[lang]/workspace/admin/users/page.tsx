import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import { UsersPanel } from "./users-panel";

export default async function SystemAdminUsersPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const locale: SupportedLocale = lang === "zh-CN" ? "zh-CN" : "en";
  return <UsersPanel locale={locale} />;
}
