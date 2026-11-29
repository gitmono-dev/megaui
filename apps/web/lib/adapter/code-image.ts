import { getMega2CommonResult, MegaBadRequestError, MegaInternalError, MegaNotFoundError, resolveMega2BaseUrl } from "@megaui/engine";
import { z } from "zod";

const entries = z.array(z.object({ name: z.string(), content_type: z.string(), oid: z.string().regex(/^[a-f0-9]{40}$/i) }).passthrough());
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_NAME = /\.(png|jpe?g|gif|webp|svg)$/i;

export async function getCodeImage(path: string, headers: Headers, env: NodeJS.ProcessEnv = process.env) {
  const segments = path.split("/");
  if (!path || path.startsWith("/") || segments.some(part => !part || part === "." || part === ".." || part.includes("\\") || Array.from(part).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) || !IMAGE_NAME.test(path)) throw new MegaBadRequestError("Invalid image path");
  const name = segments.pop()!;
  const params: Record<string, string> = { path: `/${segments.join("/")}` };
  if (env.MEGA_CODE_REFS?.trim()) params.refs = env.MEGA_CODE_REFS.trim();
  const items = await getMega2CommonResult("/api/v1/tree/content-hash", entries, { headers, searchParams: params }, env);
  const entry = items.find(item => item.name === name && item.content_type === "file");
  if (!entry) throw new MegaNotFoundError("image", path);
  const url = new URL(`/api/v1/file/blob/${entry.oid}`, resolveMega2BaseUrl(env));
  const forwarded = new Headers();
  const cookie = headers.get("cookie");
  if (cookie) forwarded.set("cookie", cookie);
  const response = await fetch(url, { headers: forwarded, signal: AbortSignal.timeout(15_000), redirect: "error", cache: "no-store" });
  if (!response.ok || !response.body) throw new MegaInternalError("Unable to load image");
  const length = Number(response.headers.get("content-length"));
  if (length > MAX_IMAGE_BYTES) throw new MegaBadRequestError("Image exceeds size limit");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_IMAGE_BYTES) { await reader.cancel(); throw new MegaBadRequestError("Image exceeds size limit"); }
    chunks.push(value);
  }
  const data = Buffer.concat(chunks);
  const contentType = /\.svg$/i.test(name) && isSvg(data) ? "image/svg+xml" : imageContentType(data);
  if (!contentType) throw new MegaBadRequestError("Unsupported image format");
  return { data, contentType };
}

function isSvg(data: Uint8Array): boolean {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(data).replace(/^\uFEFF/, "");
    return !/<!\s*(?:doctype|entity)\b/i.test(text)
      && /^\s*(?:<\?xml\s[^?]*\?>\s*)?<svg(?:\s|>)/i.test(text);
  } catch { return false; }
}

export function imageContentType(data: Uint8Array): string | undefined {
  const b = Buffer.from(data);
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255) return "image/jpeg";
  if (b.length >= 6 && (b.subarray(0, 6).toString("ascii") === "GIF87a" || b.subarray(0, 6).toString("ascii") === "GIF89a")) return "image/gif";
  if (b.length >= 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
}
