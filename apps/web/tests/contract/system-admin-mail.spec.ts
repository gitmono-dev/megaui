import { randomBytes } from "node:crypto";
import { afterAll, expect, it, vi } from "vitest";
import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, type IsolatedPostgres } from "@megaui/database/test-support";
import type { EmailSenderConfig } from "@megaui/email";
import { MegaForbiddenError } from "@megaui/engine";
import { dispatchMegaRequest, type MegaHttpMethod } from "@/lib/adapter/dispatch";
import "@/lib/adapter/handlers/mail-settings";
import { readMailOverride } from "@/lib/mail-settings";

const gate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/system-admin/gate", () => ({ requireSystemAdmin: gate }));

const sendMail = vi.hoisted(() => vi.fn());
vi.mock("@megaui/email", async importOriginal => {
  const email = await importOriginal<typeof import("@megaui/email")>();
  return {
    ...email,
    createEmailSender: ({ defaultFrom, provider }: EmailSenderConfig) => {
      if (provider.kind !== "smtp") throw new Error("Unexpected provider");
      return email.createEmailSender({ defaultFrom, provider: { ...provider, transport: { sendMail } } });
    },
  };
});

function testMail(body: unknown) {
  return dispatchMegaRequest({
    method: "POST", body, headers: new Headers(), searchParams: new URLSearchParams(),
    segments: ["system-admin", "mail", "test"],
  });
}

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
  const to = "recipient@example.com";
  await expect(testMail({ to })).rejects.toThrow("SYSTEM_ADMIN_REQUIRED");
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
  for (const address of ["bad", to + ",bob@example.com", to + "\r\nBcc: bob@example.com"]) {
    await expect(testMail({ to: address })).rejects.toThrow();
  }
  await expect(testMail({ to, subject: "custom" })).rejects.toThrow();
  await expect(testMail({ to })).resolves.toMatchObject({ success: false, reason: "simulation" });
  expect(sendMail).not.toHaveBeenCalled();
  await expect(mail("PUT", { ...form, port: 0 })).rejects.toThrow();
  await expect(mail("PUT", { ...form, password })).resolves.toMatchObject({ configured: true, hasPassword: true });
  expect(JSON.stringify(await mail("GET"))).not.toContain(password);
  expect((await getPool().query("select value from mega_site_settings where key = 'smtp'")).rows[0].value).not.toContain(password);
  await expect(mail("PUT", { ...form, host: "other.example.com" })).rejects.toThrow();
  await mail("PUT", { ...form, from: "new@example.com" });
  expect(await readMailOverride()).toMatchObject({
    defaultFrom: "new@example.com", provider: { kind: "smtp", config: { requireTLS: true, auth: { pass: password } } },
  });
  sendMail.mockResolvedValue({ messageId: "accepted" });
  await expect(testMail({ to })).resolves.toMatchObject({ success: true, provider: "smtp" });
  expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to, from: "new@example.com" }));
  await expect(testMail({ to, settings: form })).resolves.toMatchObject({ success: true });
  expect(sendMail).toHaveBeenLastCalledWith(expect.objectContaining({ to, from: form.from }));
  await expect(mail("GET")).resolves.toMatchObject({ from: "new@example.com" });
  await expect(testMail({ to, settings: { ...form, host: "other.example.com" } })).resolves.toMatchObject({ success: false, reason: "settings" });
  expect(sendMail).toHaveBeenCalledTimes(2);
  sendMail.mockRejectedValueOnce(Object.assign(new Error("535 5.7.8 " + password), {
    code: "EAUTH", command: "AUTH PLAIN", responseCode: 535,
  }));
  const failure = await testMail({ to });
  expect(failure).toMatchObject({ success: false, reason: "auth", detail: "AUTH · EAUTH · 535 · 5.7.8" });
  expect(JSON.stringify(failure)).not.toContain(password);
  for (const [command, code, reason] of [
    ["MAIL FROM", "EENVELOPE", "sender"],
    ["RCPT TO", "EENVELOPE", "recipient"],
    ["CONN", "ETIMEDOUT", "timeout"],
    ["CONN", "ENOTFOUND", "dns"],
    ["CONN", "ECONNREFUSED", "connection"],
    ["STARTTLS", "ETLS", "tls"],
  ]) {
    sendMail.mockRejectedValueOnce(Object.assign(new Error("Delivery failed"), { command, code }));
    await expect(testMail({ to })).resolves.toMatchObject({ success: false, reason });
  }
  const audit = await getPool().query("select * from system_admin_audit where action = 'mail.test'");
  expect(audit.rows).toHaveLength(11);
  expect(JSON.stringify(audit.rows)).not.toContain(password);
  expect(JSON.stringify(audit.rows)).not.toContain(to);
  await expect(mail("DELETE")).resolves.toMatchObject({ configured: false, provider: "test" });
  expect(await readMailOverride()).toBeNull();
}, 180_000);
