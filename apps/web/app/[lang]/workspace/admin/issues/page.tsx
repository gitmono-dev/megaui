import type { SupportedLocale } from "@megaui/i18n";

import { IssueMetadataPanel } from "./issue-metadata-panel";

export default async function SystemAdminIssuesPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const locale: SupportedLocale = lang === "zh-CN" ? "zh-CN" : "en";
  return <IssueMetadataPanel locale={locale} />;
}
