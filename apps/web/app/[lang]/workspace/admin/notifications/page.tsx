import { listNotificationEventTypes } from "@/lib/adapter/mega2/notification-event-types-read";
import { headers } from "next/headers";
import styles from "../admin.module.css";

export default async function SystemAdminNotificationsPage() {
  const result = await listNotificationEventTypes(await headers());
  return (
    <main className={styles.pageMain} data-mega-admin="notifications">
      <header className={styles.pageHeader}>
        <h1 className={styles.pageTitle}>Notification event types</h1>
      </header>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <tbody>
            {result.eventTypes.map(item => (
              <tr key={item.code}>
                <td className={styles.mono}>{item.code}</td>
                <td>{item.category}</td>
                <td>{item.description}</td>
                <td><span className={styles.badge}>{item.systemRequired ? "required" : "optional"}</span></td>
                <td><span className={styles.badge}>{item.defaultEnabled ? "default-on" : "default-off"}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
