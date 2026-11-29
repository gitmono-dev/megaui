import { expect, test } from "@playwright/test";

test("code admins are read only for a system admin", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { userCookie: string; adminCookie: string };
  const denied = await request.get("/en/workspace/admin/code-admins", { headers: { cookie: fixture.userCookie } });
  expect(denied.status()).toBe(403);

  const allowed = await request.get("/en/workspace/admin/code-admins", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  expect(await allowed.text()).toContain("fs_admin");
});
