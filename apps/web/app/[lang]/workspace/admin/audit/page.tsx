import { getTranslation, type SupportedLocale } from "@megaui/i18n";

import { requireSystemAdmin } from "@/lib/system-admin/gate";
import { readSystemAdminAudit } from "@/lib/system-admin/audit-read";
import { headers } from "next/headers";

export default async function SystemAdminAuditPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const locale: SupportedLocale = lang === "zh-CN" ? "zh-CN" : "en";
  const t = getTranslation(locale);
  await requireSystemAdmin(await headers());
  const audit = await readSystemAdminAudit({ limit: 50 });
  return (
    <main>
      <h1>{t.workspace.admin.audit}</h1>
      <table>
        <tbody>
          {audit.rows.map(row => (
            <tr key={row.id} data-result={row.result}>
              <td>{row.created_at}</td>
              <td>{row.actor}</td>
              <td>{row.action}</td>
              <td>{row.target_ref}</td>
              <td>{row.result}</td>
              <td>{row.reason_code}</td>
              <td>{row.request_id}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
