import { headers } from "next/headers";
import { forbidden, unauthorized } from "next/navigation";
import type { ReactNode } from "react";

import { MegaUnauthorizedError } from "@megaui/engine";

import { requireSystemAdmin, SystemAdminGateUnavailableError } from "@/lib/system-admin/gate";

export default async function SystemAdminLayout({ children }: { children: ReactNode }) {
  try {
    await requireSystemAdmin(await headers());
  } catch (error) {
    if (error instanceof MegaUnauthorizedError) unauthorized();
    if (error instanceof SystemAdminGateUnavailableError) throw error;
    forbidden();
  }
  return children;
}
