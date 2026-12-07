import { MegaBadRequestError, MegaUnauthorizedError } from "@megaui/engine";
import { z } from "zod";

import { resolveWebActor } from "@/lib/enterprise-session";
import {
  consumeLegacyEmailVerification,
  requestLegacyEmailVerification,
} from "@/lib/system-admin/login-proof";
import { registerMegaRoute, type MegaDispatchContext } from "../dispatch";
import { only } from "./shared";

const requestSchema = z.object({ email: z.string().trim().min(1).max(320).optional() }).strict();
const consumeSchema = z.object({ token: z.string().trim().min(1).max(200) }).strict();

async function requireActor(context: MegaDispatchContext) {
  const actor = await resolveWebActor(context.headers);
  if (!actor) throw new MegaUnauthorizedError("A signed-in session is required");
  return actor;
}

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "verify-email", "request"]),
  handle: async (context) => {
    const actor = await requireActor(context);
    const body = requestSchema.parse(context.body ?? {});
    return requestLegacyEmailVerification({ userId: actor.userId, requestedEmail: body.email });
  },
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "verify-email", "consume"]),
  handle: async (context) => {
    const actor = await requireActor(context);
    const body = consumeSchema.parse(context.body ?? {});
    if (!body.token) throw new MegaBadRequestError("VERIFY_EMAIL_TOKEN");
    // ADM-36: consumption runs in this request, before the response is returned.
    return consumeLegacyEmailVerification(body.token, {
      sessionId: actor.sessionId,
      actorUserId: actor.userId,
    });
  },
});
