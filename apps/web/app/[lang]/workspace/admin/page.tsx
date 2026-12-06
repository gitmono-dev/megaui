import Link from "next/link";
import { getTranslation, type SupportedLocale } from "@megaui/i18n";

export default async function SystemAdminOverviewPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const locale: SupportedLocale = lang === "zh-CN" ? "zh-CN" : "en";
  const t = getTranslation(locale);
  return (
    <main className="space-y-6 p-6">
      <h1 className="text-xl font-semibold">{t.workspace.admin.overview}</h1>
      <nav aria-label={t.workspace.admin.entry} className="flex flex-wrap gap-3">
        <Link
          href={`/${locale}/workspace/admin/users`}
          className="rounded border px-3 py-1.5 text-sm hover:bg-muted"
        >
          {t.workspace.admin.users.title}
        </Link>
        <Link
          href={`/${locale}/workspace/admin/bots`}
          data-testid="admin-nav-bots"
          className="rounded border px-3 py-1.5 text-sm hover:bg-muted"
        >
          {t.workspace.admin.bots.navLabel}
        </Link>
      </nav>
    </main>
  );
}
