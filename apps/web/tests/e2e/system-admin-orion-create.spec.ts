import { expect, test } from "@playwright/test";

test("a system admin can open the Orion page", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { adminCookie: string };
  const allowed = await request.get("/en/workspace/admin/orion", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
});
