import { listNotificationEventTypes } from "@/lib/adapter/mega2/notification-event-types-read";
import { headers } from "next/headers";

export default async function SystemAdminNotificationsPage() {
  const result = await listNotificationEventTypes(await headers());
  return (
    <main>
      <h1>Notification event types</h1>
      <table>
        <tbody>
          {result.eventTypes.map(item => (
            <tr key={item.code}>
              <td>{item.code}</td>
              <td>{item.category}</td>
              <td>{item.description}</td>
              <td>{item.systemRequired ? "required" : "optional"}</td>
              <td>{item.defaultEnabled ? "default-on" : "default-off"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
