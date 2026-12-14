import { z } from "zod";

import { createEmailSender, type EmailResponse } from "@megaui/email";
import { MegaBadRequestError } from "@megaui/engine";
import { getTranslation } from "@megaui/i18n";
import { resolveAuthMailRuntime, type AuthMailRuntime } from "./email-runtime";
import { previewSmtpSettings, readMailOverride } from "./mail-settings";

const testRequest = z.object({
  to: z.string().trim().max(254).email().refine(value => !value.toLowerCase().endsWith("@identity.invalid")),
  locale: z.enum(["en", "zh-CN"]).default("en"),
  settings: z.unknown().optional(),
}).strict();

// A remote server can echo credentials in its error text. Only expose recognized diagnostics.
function diagnostic(error: EmailResponse["error"]) {
  const text = [error?.code, error?.message].join(" ");
  const code = text.match(/\b(ENOTFOUND|EAI_AGAIN|EDNS|ETIMEDOUT|ECONNREFUSED|ECONNRESET|ECONNECTION|EHOSTUNREACH|ENETUNREACH|ESOCKET|ETLS|EAUTH|EENVELOPE|EMESSAGE|CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE)\b/)?.[0];
  const status = error?.responseCode;
  const command = error?.command?.match(/^(CONN|EHLO|HELO|STARTTLS|AUTH|MAIL FROM|RCPT TO|DATA)\b/i)?.[0].toUpperCase();
  const enhanced = text.match(/\b[45]\.\d{1,3}\.\d{1,3}\b/)?.[0];
  const detail = [command, code, status, enhanced].filter(Boolean).join(" · ");

  if (/ENOTFOUND|EAI_AGAIN|EDNS/.test(text)) return { reason: "dns", detail } as const;
  if (/ETIMEDOUT|timed? ?out/i.test(text)) return { reason: "timeout", detail } as const;
  if (/certificate|TLS|SSL|wrong version|self.signed/i.test(text)) return { reason: "tls", detail } as const;
  if (status === 535 || /EAUTH|invalid login|api key/i.test(text)) return { reason: "auth", detail } as const;
  if (command === "MAIL FROM") return { reason: "sender", detail } as const;
  if (command === "RCPT TO" || /recipient/i.test(text)) return { reason: "recipient", detail } as const;
  if (/sender|domain/i.test(text)) return { reason: "sender", detail } as const;
  if (/ECONN|ESOCKET|UNREACH|refused/i.test(text)) return { reason: "connection", detail } as const;
  return { reason: "rejected", detail } as const;
}

export async function sendTestMail(body: unknown) {
  const input = testRequest.safeParse(body);
  if (!input.success) throw new MegaBadRequestError("Enter one valid recipient email address");
  const { to, settings, locale } = input.data;
  let runtime: AuthMailRuntime;
  try {
    runtime = settings === undefined
      ? (await readMailOverride()) ?? resolveAuthMailRuntime()
      : await previewSmtpSettings(settings);
  } catch (error) {
    return { success: false, reason: error instanceof MegaBadRequestError ? "settings" : "config" } as const;
  }
  const { provider } = runtime;
  if (provider.kind === "test") return { success: false, reason: "simulation" } as const;
  const labels = getTranslation(locale).workspace.admin.mail;
  try {
    const sender = createEmailSender({
      defaultFrom: runtime.defaultFrom,
      provider: provider.kind === "smtp"
        ? { ...provider, config: { ...provider.config, timeoutMs: 15_000 } }
        : provider,
    });
    const result = await sender.sendEmail({
      to, subject: labels.testSubject, text: labels.testBody, html: "<p>" + labels.testBody + "</p>",
    });
    if (result.success) return { success: true, provider: provider.kind } as const;
    return { success: false, provider: provider.kind, ...diagnostic(result.error) } as const;
  } catch {
    return { success: false, reason: "config" } as const;
  }
}

export type MailTestResult = Awaited<ReturnType<typeof sendTestMail>>;
