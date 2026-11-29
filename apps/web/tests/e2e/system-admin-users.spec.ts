import { expect, test } from "@playwright/test";

test("non-admins get 403 without a list request and an admin sees existing users", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { userCookie: string; adminCookie: string };
  const denied = await request.get("/en/workspace/admin/users", { headers: { cookie: fixture.userCookie } });
  expect(denied.status()).toBe(403);
  expect((await (await request.get("/health")).json()).dataRequests).toBe(0);

  const allowed = await request.get("/en/workspace/admin/users", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  expect(await allowed.text()).toContain("system_admin");
  expect(await allowed.text()).toContain("<h1>Users</h1>");
});
