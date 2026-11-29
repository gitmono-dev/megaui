import { getGroup, getUserGroups, listGroupMembers } from "@/lib/adapter/mega2/groups-read";
import { headers } from "next/headers";

export default async function SystemAdminGroupDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ username?: string }>;
}) {
  const { groupId } = await params;
  const { username } = await searchParams;
  const group = await getGroup(await headers(), groupId);
  const members = await listGroupMembers(await headers(), groupId, { page: 1, per_page: 100 });
  const userGroups = username ? await getUserGroups(await headers(), username) : null;
  return (
    <main>
      <h1>{group.id} {group.name}</h1>
      <ul>{members.items.map(member => <li key={member.id}>{member.username}</li>)}</ul>
      {userGroups ? <p>{userGroups.username}: {userGroups.groups.map(group => group.id).join(",")}</p> : null}
    </main>
  );
}
