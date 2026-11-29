import { expect, test } from "@playwright/test";

test("a system admin can open the Code README editor in the admin area", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { userCookie: string; adminCookie: string };
  const denied = await request.get("/en/workspace/admin/code-readme", { headers: { cookie: fixture.userCookie } });
  expect(denied.status()).toBe(403);

  const allowed = await request.get("/en/workspace/admin/code-readme", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  expect(await allowed.text()).toContain("Code README");
  expect(await allowed.text()).toContain("textarea");
});
