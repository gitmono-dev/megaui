const ASCII_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export type ParsedSystemAdminEmails =
  | { readonly kind: "absent" }
  | { readonly kind: "invalid" }
  | { readonly kind: "emails"; readonly emails: readonly string[] };

/** Parse `MEGAUI_SYSTEM_ADMIN_EMAILS`. The invalid result never carries the raw value. */
export function parseSystemAdminEmails(raw: string | undefined): ParsedSystemAdminEmails {
  if (raw === undefined || raw.trim() === "") return { kind: "absent" };
  const items = raw.split(",").map(part => part.trim()).filter(part => part !== "");
  if (items.length === 0) return { kind: "absent" };
  const emails: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const email = item.toLowerCase();
    if (email.length > 320 || !ASCII_EMAIL.test(email) || seen.has(email)) return { kind: "invalid" };
    seen.add(email);
    emails.push(email);
  }
  return { kind: "emails", emails };
}
