import { headers } from "next/headers";
import { getMega2AdminStatus } from "@/lib/adapter/mega2/admin";
import { requireSystemAdmin } from "@/lib/system-admin/gate";
import type { SupportedLocale } from "@megaui/i18n";

import { UsersPanel } from "./users-panel";

export default async function SystemAdminUsersPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const locale: SupportedLocale = lang === "zh-CN" ? "zh-CN" : "en";
  const request = await headers();
  const viewer = await requireSystemAdmin(request);
  const probe = await getMega2AdminStatus(request).catch(() => ({ isAdmin: false }));
  return <UsersPanel locale={locale} viewerId={viewer.userId} canAdmin={probe.isAdmin} />;
}
