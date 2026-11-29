import { expect, test } from "@playwright/test";

test("a system admin can open notification event types", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { adminCookie: string };
  const allowed = await request.get("/en/workspace/admin/notifications", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  expect(await allowed.text()).toContain("issue_assigned");
});
