import Link from "next/link";
import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import styles from "./admin.module.css";

export default async function SystemAdminOverviewPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const locale: SupportedLocale = lang === "zh-CN" ? "zh-CN" : "en";
  const t = getTranslation(locale);
  const base = `/${locale}/workspace/admin`;
  const nav = t.workspace.admin.nav;

  const cards: Array<{
    key: string;
    title: string;
    href: string;
    path: string;
    testId?: string;
  }> = [
    { key: "users", title: nav.users, href: `${base}/users`, path: "/workspace/admin/users" },
    { key: "issues", title: nav.issues, href: `${base}/issues`, path: "/workspace/admin/issues" },
    { key: "bots", title: nav.bots, href: `${base}/bots`, path: "/workspace/admin/bots", testId: "admin-nav-bots" },
    { key: "codeAdmins", title: nav.codeAdmins, href: `${base}/code-admins`, path: "/workspace/admin/code-admins" },
    { key: "groups", title: nav.groups, href: `${base}/groups`, path: "/workspace/admin/groups" },
    { key: "notifications", title: nav.notifications, href: `${base}/notifications`, path: "/workspace/admin/notifications" },
    { key: "orion", title: nav.orion, href: `${base}/orion`, path: "/workspace/admin/orion" },
    { key: "pushQueue", title: nav.pushQueue, href: `${base}/push-queue`, path: "/workspace/admin/push-queue" },
    { key: "codeReadme", title: nav.codeReadme, href: `${base}/code-readme`, path: "/workspace/admin/code-readme" },
    { key: "audit", title: nav.audit, href: `${base}/audit`, path: "/workspace/admin/audit" },
  ];

  return (
    <main className={styles.pageMain} data-mega-admin="overview">
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>{t.workspace.admin.overview}</h1>
        </div>
      </header>
      <nav aria-label={t.workspace.admin.entry} className={styles.cardGrid}>
        {cards.map((card) => (
          <Link
            className={styles.navCard}
            data-testid={card.testId}
            href={card.href}
            key={card.key}
          >
            <span className={styles.navCardTitle}>{card.title}</span>
            <span className={styles.navCardPath}>{card.path}</span>
          </Link>
        ))}
      </nav>
    </main>
  );
}
