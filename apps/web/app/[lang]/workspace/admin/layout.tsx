import { headers } from "next/headers";
import { forbidden, unauthorized } from "next/navigation";
import type { ReactNode } from "react";

import { MegaUnauthorizedError } from "@megaui/engine";
import type { SupportedLocale } from "@megaui/i18n";

import { requireSystemAdmin, SystemAdminGateUnavailableError } from "@/lib/system-admin/gate";
import { AdminShell } from "./admin-shell";

export default async function SystemAdminLayout({
  children,
  params,
}: {
  children: ReactNode;
  params?: Promise<{ lang: string }>;
}) {
  try {
    await requireSystemAdmin(await headers());
  } catch (error) {
    if (error instanceof MegaUnauthorizedError) unauthorized();
    if (error instanceof SystemAdminGateUnavailableError) throw error;
    forbidden();
  }
  const resolved = params ? await params : undefined;
  const locale: SupportedLocale = resolved?.lang === "zh-CN" ? "zh-CN" : "en";
  return <AdminShell locale={locale}>{children}</AdminShell>;
}
