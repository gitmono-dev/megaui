import { expect, test } from "@playwright/test";

test("non-admins receive 403 and the overview loads no child data", async ({ request }) => {
  const health = await request.get("/health");
  expect(health.ok()).toBe(true);
  const fixture = await health.json() as { userCookie: string; adminCookie: string; dataRequests: number };
  expect(fixture.dataRequests).toBe(0);

  const denied = await request.get("/en/workspace/admin", { headers: { cookie: fixture.userCookie } });
  expect(denied.status()).toBe(403);

  const allowed = await request.get("/en/workspace/admin", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  expect(await allowed.text()).toContain("System overview");

  const after = await request.get("/health");
  expect((await after.json()).dataRequests).toBe(0);
});
