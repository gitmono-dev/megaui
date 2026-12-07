import type { SupportedLocale } from "@megaui/i18n";

import { VerifyEmailClient } from "./verify-email-client";

export default async function SystemAdminVerifyEmailPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ lang }, { token }] = await Promise.all([params, searchParams]);
  const locale: SupportedLocale = lang === "zh-CN" ? "zh-CN" : "en";
  return <VerifyEmailClient locale={locale} token={typeof token === "string" ? token : ""} />;
}
