import { readPushQueue } from "@/lib/adapter/mega2/push-queue-read";
import { headers } from "next/headers";
import styles from "../admin.module.css";

export default async function SystemAdminPushQueuePage() {
  const result = await readPushQueue(await headers());
  return (
    <main className={styles.pageMain} data-mega-admin="push-queue">
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>Push queue</h1>
      </header>
      <pre className={styles.preBlock}>{JSON.stringify(result.snapshot)}</pre>
      <pre className={styles.preBlock}>{JSON.stringify(result.metrics)}</pre>
    </main>
  );
}
