import { verifyInternalBridgeToken } from "@megaui/engine";
import { z } from "zod";

import { getCollabDomain } from "@/lib/engine";

const requestSchema = z.object({
  docId: z.string().min(1).max(256),
  userId: z.string().min(1).max(256),
});

export async function POST(request: Request) {
  if (!verifyInternalBridgeToken(request.headers.get("authorization"))) {
    return new Response(null, { status: 401 });
  }
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return new Response(null, { status: 400 });
  const access = await getCollabDomain().authz.resolveDocAccess(body.data.docId, body.data.userId);
  return Response.json(access);
}
