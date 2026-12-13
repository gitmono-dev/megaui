import { getPool } from "@megaui/database";
import { MegaUnauthorizedError } from "@megaui/engine";
import { resolveWebActor } from "@/lib/enterprise-session";
import { registerMegaRoute } from "../dispatch";
import { only } from "./shared";

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["account-security"]),
  handle: async ({ headers }) => {
    const actor = await resolveWebActor(headers);
    if (!actor) throw new MegaUnauthorizedError("A signed-in session is required");
    const { rows } = await getPool().query(
      'select id, user_agent as "userAgent", ip_address as "ipAddress" from "session" ' +
      'where user_id = $1 and expires_at > now() and impersonated_by is null ' +
      'order by (id = $2) desc, created_at desc',
      [actor.userId, actor.sessionId],
    );
    return { sessions: rows, managed: actor.kind === "feishu" };
  },
});
