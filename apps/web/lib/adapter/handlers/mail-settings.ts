import { getPool } from "@megaui/database";
import { mailSettingsView, saveMailSettings } from "@/lib/mail-settings";
import { writeSystemAdminAudit } from "@/lib/system-admin/audit-write";
import { requireSystemAdmin } from "@/lib/system-admin/gate";
import { registerMegaRoute } from "../dispatch";
import { only } from "./shared";

registerMegaRoute({
  match: (method, segments) => ["GET", "PUT", "DELETE"].includes(method) && only(segments, ["system-admin", "mail"]),
  handle: async ({ method, headers, body }) => {
    const actor = await requireSystemAdmin(headers);
    if (method === "GET") return mailSettingsView();
    if (method === "PUT") await saveMailSettings(body, actor.userId);
    else await getPool().query("delete from mega_site_settings where key = 'smtp'");
    await writeSystemAdminAudit({
      actorUserId: actor.userId, action: "mail.smtp", result: "success",
      reasonCode: method === "PUT" ? "UPDATED" : "RESET",
    });
    return mailSettingsView();
  },
});
