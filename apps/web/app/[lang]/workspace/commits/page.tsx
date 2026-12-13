"use client";

import { GitCommitHorizontal } from "lucide-react";
import Link from "next/link";

import { useTranslation } from "@/hooks/use-translation";
import { CodeTime } from "../code/components/code-entry-list";
import { Author, useCodeHistory } from "../code/components/code-overview";
import { Breadcrumb, CommitError, CopySha, Pager, useCommitPage } from "./shared";
import styles from "./commits.module.css";

export default function CommitHistory() {
  const { locale, t } = useTranslation();
  const text = t.workspace.code.overview;
  const page = useCommitPage();
  const query = useCodeHistory(page);
  const items = query.data?.items ?? [];
  const count = query.data?.total ?? items.length;
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: "long" });
  const groups = new Map<string, typeof items>();
  for (const item of items) {
    const date = item.date ? formatter.format(new Date(item.date)) : t.common.notAvailable;
    const group = groups.get(date) ?? [];
    group.push(item);
    groups.set(date, group);
  }
  return (
    <main className={styles.page} data-mega-code="commits">
      <Breadcrumb />
      <h1>{text.history}</h1>
      {query.isPending ? <p aria-busy="true">{t.common.loading}</p>
        : query.isError ? <CommitError retry={() => void query.refetch()} />
        : !items.length && <p>{text.noHistory}</p>}
      {[...groups].map(([date, commits]) => (
        <section className={styles.group} key={date}>
          <h2><GitCommitHorizontal size={18} aria-hidden />{date}</h2>
          <ul>
            {commits.map(item => {
              const href = "/" + locale + "/workspace/commits/" + item.sha;
              return (
                <li key={item.sha}>
                  <div className={styles.summary}>
                    <Link href={href} prefetch={false}>{item.message || item.sha.slice(0, 7)}</Link>
                    <div className={styles.meta}>
                      {item.author ? <Author name={item.author} /> : text.system}
                      <CodeTime value={item.date} now={query.dataUpdatedAt} />
                    </div>
                  </div>
                  <div className={styles.actions}>
                    <CopySha sha={item.sha} />
                    <Link title={item.sha} href={href} prefetch={false}><code>{item.sha.slice(0, 7)}</code></Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {query.data && <Pager page={page} pages={Math.ceil(count / 30)} />}
    </main>
  );
}
