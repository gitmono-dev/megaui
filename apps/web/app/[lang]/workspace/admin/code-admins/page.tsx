import { readCodeAdmins } from "@/lib/adapter/mega2/code-gate";
import { headers } from "next/headers";

export default async function SystemAdminCodeAdminsPage() {
  const result = await readCodeAdmins(await headers());
  return (
    <main>
      <h1>Code admins</h1>
      <ul>{result.admins.map(admin => <li key={admin}>{admin}</li>)}</ul>
    </main>
  );
}
