import { randomBytes } from "node:crypto";
import { afterAll, expect, it, vi } from "vitest";
import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, type IsolatedPostgres } from "@megaui/database/test-support";
import { MegaForbiddenError } from "@megaui/engine";
import { dispatchMegaRequest, type MegaHttpMethod } from "@/lib/adapter/dispatch";
import "@/lib/adapter/handlers/mail-settings";
import { readMailOverride } from "@/lib/mail-settings";

const gate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/system-admin/gate", () => ({ requireSystemAdmin: gate }));

let db: IsolatedPostgres | undefined;
afterAll(async () => {
  await closeDatabaseClient();
  await db?.destroy();
  vi.unstubAllEnvs();
}, 120_000);

function mail(method: MegaHttpMethod, body?: unknown) {
  return dispatchMegaRequest({ method, body, headers: new Headers(), searchParams: new URLSearchParams(), segments: ["system-admin", "mail"] });
}

it("restricts SMTP settings, protects retained secrets and restores deployment delivery", async () => {
  gate.mockRejectedValue(new MegaForbiddenError("SYSTEM_ADMIN_REQUIRED"));
  for (const method of ["GET", "PUT", "DELETE"] as const) await expect(mail(method)).rejects.toThrow("SYSTEM_ADMIN_REQUIRED");
  db = await createIsolatedPostgres();
  await db.migrate();
  vi.stubEnv("DATABASE_URL", db.databaseUrl);
  vi.stubEnv("BETTER_AUTH_SECRET", randomBytes(32).toString("hex"));
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("EMAIL_PROVIDER", "test");
  vi.stubEnv("EMAIL_DEFAULT_FROM", "defaults@example.com");
  await getPool().query(`insert into "user" (id, name, email, email_verified) values ('admin', 'Admin', 'admin@example.com', true)`);
  gate.mockResolvedValue({ userId: "admin" });
  const password = randomBytes(18).toString("hex");
  const form = { host: "smtp.example.com", port: 587, from: "mail@example.com", secure: false, user: "sender", password: "" };
  await expect(mail("PUT", { ...form, port: 0 })).rejects.toThrow();
  await expect(mail("PUT", { ...form, password })).resolves.toMatchObject({ configured: true, hasPassword: true });
  expect(JSON.stringify(await mail("GET"))).not.toContain(password);
  expect((await getPool().query("select value from mega_site_settings where key = 'smtp'")).rows[0].value).not.toContain(password);
  await expect(mail("PUT", { ...form, host: "other.example.com" })).rejects.toThrow();
  await mail("PUT", { ...form, from: "new@example.com" });
  expect(await readMailOverride()).toMatchObject({
    defaultFrom: "new@example.com", provider: { kind: "smtp", config: { requireTLS: true, auth: { pass: password } } },
  });
  await expect(mail("DELETE")).resolves.toMatchObject({ configured: false, provider: "test" });
  expect(await readMailOverride()).toBeNull();
}, 180_000);
