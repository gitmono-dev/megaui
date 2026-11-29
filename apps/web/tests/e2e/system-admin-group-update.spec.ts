import { expect, test } from "@playwright/test";

test("a system admin can open the group page", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { adminCookie: string };
  const allowed = await request.get("/en/workspace/admin/groups", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  expect(await allowed.text()).toContain("Group A");
});
