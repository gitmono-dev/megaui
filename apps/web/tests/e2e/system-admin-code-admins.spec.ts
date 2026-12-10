import { expect, test } from "@playwright/test";

test("code admins show who each root admin is and guard the last one", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { userCookie: string; adminCookie: string };
  const denied = await request.get("/en/workspace/admin/code-admins", { headers: { cookie: fixture.userCookie } });
  expect(denied.status()).toBe(403);

  const allowed = await request.get("/en/workspace/admin/code-admins", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  const text = await allowed.text();
  expect(text).toContain("fs_admin");
  expect(text).toContain("Admin Person");
  expect(text).toContain("admin@example.com");
  expect(text).toMatch(/data-mega-admin="root-admin-remove" disabled/);
});
