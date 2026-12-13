import { ArrowRight, Check, ChevronLeft, ChevronRight, Copy } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { useTranslation } from "@/hooks/use-translation";
import styles from "./commits.module.css";

export function useCommitPage() {
  const query = useSearchParams();
  const page = Number(query?.get("page"));
  return Number.isSafeInteger(page) && page > 0 && page <= 1_000_000 ? page : 1;
}

export function Breadcrumb({ sha }: { sha?: string }) {
  const { locale, t } = useTranslation();
  const text = t.workspace.code.overview;
  const base = "/" + locale + "/workspace";
  return (
    <nav className={styles.crumbs}>
      <Link href={base + "/code"}>{text.code}</Link> <span aria-hidden>/</span>
      {sha ? <><Link href={base + "/commits"}>{text.history}</Link> / <code>{sha.slice(0, 7)}</code></> : <span>{text.history}</span>}
    </nav>
  );
}

export function CopySha({ sha }: { sha: string }) {
  const { t } = useTranslation();
  const text = t.workspace.code.overview;
  const [status, setStatus] = useState<"copy" | "copied" | "copyFailed">("copy");
  const Icon = status === "copied" ? Check : Copy;
  return (
    <button type="button" title={text[status]} aria-label={text[status]} onClick={async () => {
      try {
        await navigator.clipboard.writeText(sha);
        setStatus("copied");
      } catch {
        setStatus("copyFailed");
      }
      setTimeout(() => setStatus("copy"), 2000);
    }}>
      <Icon size={15} aria-hidden />
    </button>
  );
}

export function CommitError({ retry }: { retry: () => void }) {
  const { t } = useTranslation();
  return <div className={styles.bar} role="alert">
    {t.workspace.code.overview.failure}
    <button type="button" onClick={retry}>{t.workspace.code.retry}</button>
  </div>;
}

export function Pager({ page, pages }: { page: number; pages: number }) {
  const { t, locale } = useTranslation();
  const text = t.workspace.code.overview;
  const pathname = usePathname();
  const router = useRouter();
  if (pages <= 1 && page === 1) return null;
  const href = (n: number) => pathname + "?page=" + n;
  const count = Math.max(1, pages);
  return (
    <nav className={styles.pager}>
      {page > 1 && <Link href={href(Math.min(count, page - 1))} prefetch={false}>
        <ChevronLeft size={15} aria-hidden />{t.actions.previous}
      </Link>}
      <span>{text.page.replace("{page}", String(page)).replace("{total}", count.toLocaleString(locale))}</span>
      {pages > 5 && <form onSubmit={event => {
        event.preventDefault();
        const target = Number(new FormData(event.currentTarget).get("page"));
        if (Number.isInteger(target) && target >= 1 && target <= pages) router.push(href(target));
      }}>
        <input key={page} type="number" name="page" min={1} max={pages} defaultValue={page} aria-label={text.jump} />
        <button type="submit" aria-label={text.jump} title={text.jump}><ArrowRight size={15} aria-hidden /></button>
      </form>}
      {page < pages && <Link href={href(page + 1)} prefetch={false}>
        {t.actions.next}<ChevronRight size={15} aria-hidden />
      </Link>}
    </nav>
  );
}
