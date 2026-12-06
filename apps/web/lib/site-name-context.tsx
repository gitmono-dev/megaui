"use client";

import { createContext, useContext, type ReactNode } from "react";

import { DEFAULT_SITE_NAME, getSiteName } from "@/lib/site-name";

const SiteNameContext = createContext<string | null>(null);

/** Provides the runtime server-resolved `MEGA_SITE_NAME` to client components. */
export function SiteNameProvider({
  siteName,
  children,
}: {
  siteName: string;
  children: ReactNode;
}) {
  const normalized = siteName.trim() || DEFAULT_SITE_NAME;
  return <SiteNameContext.Provider value={normalized}>{children}</SiteNameContext.Provider>;
}

export function useSiteName(): string {
  const fromContext = useContext(SiteNameContext);
  return fromContext ?? getSiteName();
}
