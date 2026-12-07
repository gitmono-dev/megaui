import { getOrionTaskForSystemAdmin } from "@/lib/adapter/orion-admin-get";
import { headers } from "next/headers";
import styles from "../admin.module.css";

export default async function SystemAdminOrionPage({
  searchParams,
}: {
  searchParams: Promise<{ taskId?: string }>;
}) {
  const { taskId } = await searchParams;
  if (!taskId) {
    return (
      <main className={styles.pageMain} data-mega-admin="orion">
        <header className={styles.pageHeader}>
          <h1 className={styles.pageTitle}>Orion task</h1>
        </header>
      </main>
    );
  }
  const task = await getOrionTaskForSystemAdmin(await headers(), taskId);
  return (
    <main className={styles.pageMain} data-mega-admin="orion">
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>Orion task</h1>
      </header>
      <pre className={styles.preBlock}>{JSON.stringify(task)}</pre>
    </main>
  );
}
