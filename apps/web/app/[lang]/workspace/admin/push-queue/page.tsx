import { readPushQueue } from "@/lib/adapter/mega2/push-queue-read";
import { headers } from "next/headers";

export default async function SystemAdminPushQueuePage() {
  const result = await readPushQueue(await headers());
  return (
    <main>
      <h1>Push queue</h1>
      <pre>{JSON.stringify(result.snapshot)}</pre>
      <pre>{JSON.stringify(result.metrics)}</pre>
    </main>
  );
}
