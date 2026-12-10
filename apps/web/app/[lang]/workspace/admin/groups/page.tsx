import { headers } from "next/headers";

import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import { readCedarAclForAdmin } from "@/lib/system-admin/cedar-acl";
import { CodeGateNotice, codeGateMessage } from "../components/code-gate-notice";
import { CedarAclPanel } from "./cedar-acl-panel";
import type { CedarAclView } from "./cedar-types";

export default async function SystemAdminCedarAclPage({
  params,
}: {
  params?: Promise<{ lang: string }>;
}) {
  const resolved = params ? await params : undefined;
  const locale: SupportedLocale = resolved?.lang === "zh-CN" ? "zh-CN" : "en";
  let initial: CedarAclView;
  try {
    initial = await readCedarAclForAdmin(await headers());
  } catch (error) {
    const message = codeGateMessage(error, locale);
    if (message === null) throw error;
    return <CodeGateNotice dataAdmin="groups" message={message} title={getTranslation(locale).workspace.admin.cedar.title} />;
  }
  return <CedarAclPanel initial={initial} locale={locale} />;
}
