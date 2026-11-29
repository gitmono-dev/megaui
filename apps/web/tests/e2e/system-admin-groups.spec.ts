import { expect, test } from "@playwright/test";

test("groups preserve large decimal ids and non-admins get 403", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { userCookie: string; adminCookie: string };
  const denied = await request.get("/en/workspace/admin/groups", { headers: { cookie: fixture.userCookie } });
  expect(denied.status()).toBe(403);

  const allowed = await request.get("/en/workspace/admin/groups", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  const text = await allowed.text();
  expect(text).toContain("9007199254740992");
  expect(text).toContain("9007199254740993");
});
