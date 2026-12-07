import Link from "next/link";

import { CreateGroupForm } from "./create-group";
import { listGroups } from "@/lib/adapter/mega2/groups-read";
import { headers } from "next/headers";
import styles from "../admin.module.css";

export default async function SystemAdminGroupsPage() {
  const result = await listGroups(await headers(), { page: 1, per_page: 100 });
  return (
    <main className={styles.pageMain} data-mega-admin="groups">
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>Groups</h1>
      </header>
      <section className={styles.card}>
        <CreateGroupForm />
      </section>
      <ul className={styles.list}>
        {result.items.map(group => (
          <li key={group.id}><Link href={`groups/${group.id}`}>{group.id} {group.name}</Link></li>
        ))}
      </ul>
    </main>
  );
}
