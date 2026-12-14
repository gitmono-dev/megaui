import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { z } from "zod";

import { getPool } from "@megaui/database";
import { MegaBadRequestError } from "@megaui/engine";
import { resolveAuthMailRuntime, type AuthMailRuntime } from "./email-runtime";
import { getRuntimeSecrets } from "./env";

const fields = z.object({
  host: z.string().trim().max(253).regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  from: z.string().trim().max(254).email(),
  user: z.string().trim().max(320).regex(/^[^\r\n]*$/),
});
const inputSchema = fields.extend({ password: z.string().max(4096) }).strict();
const storedSchema = fields.extend({ secret: z.string() });
type Settings = z.infer<typeof fields>;

function key() {
  return Buffer.from(hkdfSync("sha256", getRuntimeSecrets().betterAuthSecret, "", "megaui-smtp-v1", 32));
}

function endpoint(s: Settings) {
  return JSON.stringify([s.host, s.port, s.secure, s.user]);
}

function encrypt(settings: Settings, password: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(endpoint(settings)));
  return Buffer.concat([iv, cipher.update(password, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
}

function decrypt(settings: Settings, secret: string) {
  const bytes = Buffer.from(secret, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(endpoint(settings)));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString("utf8");
}

async function stored() {
  const { rows } = await getPool().query<{ value: string }>("select value from mega_site_settings where key = 'smtp'");
  return rows[0] ? storedSchema.parse(JSON.parse(rows[0].value)) : null;
}

export async function readMailOverride(): Promise<AuthMailRuntime | null> {
  const settings = await stored();
  if (!settings) return null;
  return smtpRuntime(settings, settings.user ? decrypt(settings, settings.secret) : "");
}

function smtpRuntime(settings: Settings, pass: string): AuthMailRuntime {
  const { host, port, secure, user, from } = settings;
  const auth = user ? { user, pass } : undefined;
  return { defaultFrom: from, provider: { kind: "smtp", config: { host, port, secure, requireTLS: !secure, auth } } };
}

export async function mailSettingsView() {
  const saved = await stored();
  if (saved) {
    const { secret, ...settings } = saved;
    return { ...settings, configured: true, hasPassword: !!secret, provider: "smtp" };
  }
  const { defaultFrom, provider } = resolveAuthMailRuntime();
  const smtp = provider.kind === "smtp" ? provider.config : null;
  return {
    configured: false, provider: provider.kind, from: defaultFrom, host: smtp?.host ?? "",
    port: smtp?.port ?? 587, secure: smtp?.secure ?? false, user: smtp?.auth?.user ?? "", hasPassword: false,
  };
}

async function prepareSettings(body: unknown) {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) throw new MegaBadRequestError("Invalid SMTP settings");
  const { password, ...settings } = parsed.data;
  let pass = password;
  if (password) {
    if (!settings.user) throw new MegaBadRequestError("Missing SMTP username");
  } else if (settings.user) {
    // Never forward a retained credential to a different server or account.
    const previous = await stored();
    if (!previous?.secret || endpoint(settings) !== endpoint(previous)) {
      throw new MegaBadRequestError("Re-enter the SMTP password");
    }
    pass = decrypt(previous, previous.secret);
  }
  return { settings, pass };
}

export async function previewSmtpSettings(body: unknown) {
  const { settings, pass } = await prepareSettings(body);
  return smtpRuntime(settings, pass);
}

export async function saveMailSettings(body: unknown, actorId: string) {
  const { settings, pass } = await prepareSettings(body);
  const secret = pass ? encrypt(settings, pass) : "";
  await getPool().query(
    `insert into mega_site_settings (key, value, updated_by) values ('smtp', $1, $2)
     on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
    [JSON.stringify({ ...settings, secret }), actorId],
  );
}
