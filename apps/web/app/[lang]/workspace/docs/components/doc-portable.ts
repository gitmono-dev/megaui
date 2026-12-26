import { exportPages, type ArchivePage } from "@megaui/core";
import { megaGet } from "@megaui/ui/query";

export type Attachment = { src: string; content: string };
export async function pack(pages: ArchivePage[]) {
  const { base } = await megaGet<{ base: string }>(["docs", "attachment-base"]);
  const data = exportPages(pages);
  const items: Attachment[] = [];
  const sources = new Set(
    pages.flatMap((page) =>
      [...page.body.matchAll(/https?:\/\/[^"\s()\\]+\/attachments\/[^"\s()\\]+/g)].map((m) => m[0]),
    ),
  );
  let size = new Blob([data]).size;
  for (const src of sources) {
    if (!base || !new URL(src).href.startsWith(base + "/attachments/")) continue;
    const response = await fetch(src, { credentials: "omit", redirect: "error" });
    if (!response.ok) throw Error("Unavailable attachment");
    const blob = await response.blob();
    if (!/^image\/(png|jpeg|webp|gif|bmp)$/.test(blob.type) || blob.size > 10 * 1024 * 1024)
      throw Error("Unsupported attachment");
    const content = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
    size += content.length + src.length + 64;
    if (size > 10 * 1024 * 1024) throw Error("Bundle too large");
    items.push({ src, content });
  }
  return JSON.stringify({ ...JSON.parse(data), attachments: items });
}

export async function unpack(pages: ArchivePage[], items: Attachment[]) {
  let copies = pages;
  for (const { src, content } of items) {
    const match = /^data:image\/(png|jpeg|webp|gif|bmp);base64,([a-zA-Z0-9+/=]+)$/.exec(content);
    if (
      !match ||
      !/^https?:\/\/[^"\s\\]+\/attachments\/[^"\s\\]+$/.test(src) ||
      !copies.some((p) => p.body.includes(src))
    )
      throw Error("Invalid attachment");
    const bytes = Uint8Array.from(atob(match[2]!), (ch) => ch.charCodeAt(0));
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: "image/" + match[1] }), "attachment." + match[1]);
    const result = await fetch("/api/upload?purpose=attachment", { method: "POST", body: form });
    if (!result.ok) throw Error("Upload failed");
    const url = (await result.json()).data?.url;
    if (!url) throw Error("Invalid upload");
    copies = copies.map((p) => ({ ...p, body: p.body.replaceAll(src, () => url) }));
  }
  return copies;
}
