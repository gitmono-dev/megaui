import { expect, test } from "@playwright/test";

test("the Cedar access-control page is for system admins only and shows enforcement, groups and directory rules", async ({ request }) => {
  const fixture = await (await request.get("/health")).json() as { userCookie: string; adminCookie: string };
  const denied = await request.get("/en/workspace/admin/groups", { headers: { cookie: fixture.userCookie } });
  expect(denied.status()).toBe(403);

  const allowed = await request.get("/en/workspace/admin/groups", { headers: { cookie: fixture.adminCookie } });
  expect(allowed.status()).toBe(200);
  const text = await allowed.text();
  expect(text).toContain("Access control");
  expect(text).toContain('data-enforcement="enforce"');
  expect(text).toContain("Maintainers (matainer)");
  expect(text).toContain('data-cedar-repo="/"');
  // The retired mega_group listing (numeric group ids) is gone.
  expect(text).not.toContain("9007199254740992");
});
