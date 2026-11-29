import { getTranslation, type SupportedLocale } from "@megaui/i18n";

export default async function SystemAdminOverviewPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const locale: SupportedLocale = lang === "zh-CN" ? "zh-CN" : "en";
  const t = getTranslation(locale);
  return (
    <main>
      <h1>{t.workspace.admin.overview}</h1>
    </main>
  );
}
