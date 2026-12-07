import { readCodeAdmins } from "@/lib/adapter/mega2/code-gate";
import { headers } from "next/headers";
import styles from "../admin.module.css";

export default async function SystemAdminCodeAdminsPage() {
  const result = await readCodeAdmins(await headers());
  return (
    <main className={styles.pageMain} data-mega-admin="code-admins">
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>Code admins</h1>
      </header>
      <ul className={styles.list}>{result.admins.map(admin => <li className={styles.mono} key={admin}>{admin}</li>)}</ul>
    </main>
  );
}
