import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import { requireSystemAdmin } from "@/lib/system-admin/gate";
import { readSystemAdminAudit } from "@/lib/system-admin/audit-read";
import { headers } from "next/headers";
import styles from "../admin.module.css";

export default async function SystemAdminAuditPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const locale: SupportedLocale = lang === "zh-CN" ? "zh-CN" : "en";
  const t = getTranslation(locale);
  await requireSystemAdmin(await headers());
  const audit = await readSystemAdminAudit({ limit: 50 });
  return (
    <main className={styles.pageMain} data-mega-admin="audit">
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>{t.workspace.admin.audit}</h1>
      </header>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <tbody>
            {audit.rows.map(row => (
              <tr key={row.id} data-result={row.result}>
                <td className={styles.mono}>{row.created_at}</td>
                <td>{row.actor}</td>
                <td className={styles.mono}>{row.action}</td>
                <td className={styles.mono}>{row.target_ref}</td>
                <td><span className={styles.badge}>{row.result}</span></td>
                <td className={styles.mono}>{row.reason_code}</td>
                <td className={styles.mono}>{row.request_id}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
