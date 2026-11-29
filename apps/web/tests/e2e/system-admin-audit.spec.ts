import { expect, test } from "@playwright/test";

test("non-admins get 403 and the audit distinguishes all result kinds", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { userCookie: string; adminCookie: string };
  const denied = await request.get("/en/workspace/admin/audit", { headers: { cookie: fixture.userCookie } });
  expect(denied.status()).toBe(403);
  expect((await (await request.get("/health")).json()).dataRequests).toBe(0);

  const allowed = await request.get("/en/workspace/admin/audit", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  const text = await allowed.text();
  for (const result of ["success", "rejected", "upstream_failed", "unknown"]) {
    expect(text).toContain(result);
  }
});
