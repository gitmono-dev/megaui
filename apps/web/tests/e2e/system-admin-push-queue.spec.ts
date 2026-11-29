import { expect, test } from "@playwright/test";

test("a system admin sees push queue snapshot and metrics without controls", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { adminCookie: string };
  const allowed = await request.get("/en/workspace/admin/push-queue", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  const text = await allowed.text();
  expect(text).toContain("queued");
  expect(text).toContain("rate");
  expect(text).not.toContain("pause");
  expect(text).not.toContain("resume");
  expect(text).not.toContain("cancel");
});
