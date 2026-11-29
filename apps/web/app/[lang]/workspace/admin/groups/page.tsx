import Link from "next/link";

import { CreateGroupForm } from "./create-group";
import { listGroups } from "@/lib/adapter/mega2/groups-read";
import { headers } from "next/headers";

export default async function SystemAdminGroupsPage() {
  const result = await listGroups(await headers(), { page: 1, per_page: 100 });
  return (
    <main>
      <h1>Groups</h1>
      <CreateGroupForm />
      <ul>
        {result.items.map(group => (
          <li key={group.id}><Link href={`groups/${group.id}`}>{group.id} {group.name}</Link></li>
        ))}
      </ul>
    </main>
  );
}
