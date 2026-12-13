"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import type { SupportedLocale } from "@megaui/i18n";

import { useTranslation } from "@/hooks/use-translation";
import styles from "./admin.module.css";

import { adminSections } from "./sections";

export function AdminShell({
  locale,
  children,
}: {
  readonly locale: SupportedLocale;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation();
  const pathname = usePathname() ?? "";
  const base = `/${locale}/workspace/admin`;
  const navLabels = t.workspace.admin.nav;

  const items = [
    { key: "overview" as const, href: base, exact: true },
    ...adminSections.map(([key, path]) => ({ key, href: base + "/" + path, exact: false })),
  ];

  return (
    <div className={styles.shell} data-mega-admin="shell">
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <div className={styles.brandRow}>
            <div className={styles.titleRow}>
              <span className={styles.eyebrow}>{t.workspace.admin.entry}</span>
            </div>
          </div>
          <nav aria-label={t.workspace.admin.entry} className={styles.navTabs}>
            {items.map((item) => {
              const active = item.exact
                ? pathname === item.href || pathname === `${item.href}/`
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  aria-current={active ? "page" : undefined}
                  className={styles.navTab}
                  data-active={active ? "true" : undefined}
                  href={item.href}
                  key={item.key}
                >
                  {navLabels[item.key]}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>
      <div className={styles.content}>{children}</div>
    </div>
  );
}
