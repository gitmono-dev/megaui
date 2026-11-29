import { getOrionTaskForSystemAdmin } from "@/lib/adapter/orion-admin-get";
import { headers } from "next/headers";

export default async function SystemAdminOrionPage({
  searchParams,
}: {
  searchParams: Promise<{ taskId?: string }>;
}) {
  const { taskId } = await searchParams;
  if (!taskId) return <main><h1>Orion task</h1></main>;
  const task = await getOrionTaskForSystemAdmin(await headers(), taskId);
  return (
    <main>
      <h1>Orion task</h1>
      <pre>{JSON.stringify(task)}</pre>
    </main>
  );
}
