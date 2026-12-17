import { env } from "@/lib/env";

const headers = { "Cache-Control": "no-cache, no-store, must-revalidate" };

export function GET() {
  return Response.json({ application: env.MEGAUI_APP_NAME, status: "alive" }, { headers });
}

export function HEAD() {
  return new Response(null, { headers });
}
