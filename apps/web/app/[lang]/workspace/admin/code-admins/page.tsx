import { headers } from "next/headers";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import { readCodeAdminsForAdmin } from "@/lib/system-admin/cedar-acl";
import { CodeGateNotice, codeGateMessage } from "../components/code-gate-notice";
import { CodeAdminsPanel, type CodeAdminsData } from "./code-admins-panel";

export default async function SystemAdminCodeAdminsPage({
  params,
}: {
  params?: Promise<{ lang: string }>;
}) {
  const resolved = params ? await params : undefined;
  const locale: SupportedLocale = resolved?.lang === "zh-CN" ? "zh-CN" : "en";
  let initial: CodeAdminsData;
  try {
    initial = await readCodeAdminsForAdmin(await headers());
  } catch (error) {
    const message = codeGateMessage(error, locale);
    if (message === null) throw error;
    return (
      <CodeGateNotice
        dataAdmin="code-admins"
        message={message}
        title={getTranslation(locale).workspace.admin.codeAdmins.title}
      />
    );
  }
  return <CodeAdminsPanel initial={initial} locale={locale} />;
}
