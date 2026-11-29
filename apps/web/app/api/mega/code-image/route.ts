import { resolveWebActor } from "@/lib/enterprise-session";
import { getCodeImage } from "@/lib/adapter/code-image";
import { megaFailureResponse } from "@/lib/adapter/envelope";
import { mapMegaErrorToHttpResponse, unauthorizedMegaResponse } from "@/lib/adapter/errors";

export async function GET(request: Request) {
  if (!await resolveWebActor(request.headers)) {
    const { status, body } = unauthorizedMegaResponse(request);
    return megaFailureResponse(body, status);
  }
  try {
    const { data, contentType } = await getCodeImage(new URL(request.url).searchParams.get("path") ?? "", request.headers);
    return new Response(new Uint8Array(data), { headers: { "Content-Type": contentType, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
  } catch (error) {
    const { status, body } = mapMegaErrorToHttpResponse(error, request);
    return megaFailureResponse(body, status);
  }
}
