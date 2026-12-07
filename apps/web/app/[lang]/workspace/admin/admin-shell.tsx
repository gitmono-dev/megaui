"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import type { SupportedLocale } from "@megaui/i18n";

import { useTranslation } from "@/hooks/use-translation";
import styles from "./admin.module.css";

interface NavItem {
  key: keyof ReturnType<typeof useTranslation>["t"]["workspace"]["admin"]["nav"];
  href: string;
  exact?: boolean;
}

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

  const items: readonly NavItem[] = [
    { key: "overview", href: base, exact: true },
    { key: "users", href: `${base}/users` },
    { key: "issues", href: `${base}/issues` },
    { key: "bots", href: `${base}/bots` },
    { key: "codeAdmins", href: `${base}/code-admins` },
    { key: "groups", href: `${base}/groups` },
    { key: "notifications", href: `${base}/notifications` },
    { key: "orion", href: `${base}/orion` },
    { key: "pushQueue", href: `${base}/push-queue` },
    { key: "codeReadme", href: `${base}/code-readme` },
    { key: "audit", href: `${base}/audit` },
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
