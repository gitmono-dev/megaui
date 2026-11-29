import { expect, test } from "@playwright/test";

test("a system admin sees the group create control", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { adminCookie: string };
  const allowed = await request.get("/en/workspace/admin/groups", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  const text = await allowed.text();
  expect(text).toContain("Create group");
  expect(text).toContain("9007199254740992");
});
