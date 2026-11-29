import { expect, test } from "@playwright/test";

test("a system admin sees notification event types without a save button", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { adminCookie: string };
  const allowed = await request.get("/en/workspace/admin/notifications", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  const text = await allowed.text();
  expect(text).toContain("issue_assigned");
  expect(text).toContain("required");
  expect(text).toContain("default-on");
  expect(text).not.toContain("Save");
});
