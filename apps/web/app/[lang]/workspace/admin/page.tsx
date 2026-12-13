import Link from "next/link";
import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import { adminSections } from "./sections";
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

  return (
    <main className={styles.pageMain} data-mega-admin="overview">
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>{t.workspace.admin.overview}</h1>
        </div>
      </header>
      <nav aria-label={t.workspace.admin.entry} className={styles.cardGrid}>
        {adminSections.map(([key, path]) => (
          <Link
            className={styles.navCard}
            data-testid={"admin-nav-" + path}
            href={base + "/" + path}
            key={key}
          >
            <span className={styles.navCardTitle}>{nav[key]}</span>
            <span className={styles.navCardDescription}>{t.workspace.admin.descriptions[key]}</span>
          </Link>
        ))}
      </nav>
    </main>
  );
}
