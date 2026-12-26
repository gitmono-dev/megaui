"use client";

import { useState } from "react";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { exportPages, importPages, type ArchivePage } from "@megaui/core";
import { megaPost, megaQueryKeys } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import { announceDocChange } from "./doc-discovery";
import styles from "./doc-tools.module.css";
import { asMarkdown, fromEdn, toEdn, markdownPage, roamPages } from "./doc-formats";
import { pack, unpack, type Attachment } from "./doc-portable";

function download(data: string, name: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadPages(pages: ArchivePage[]) {
  download(exportPages(pages), "megaui-pages.json");
}

function printNotes(pages: ArchivePage[]) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;left:-10000px;width:850px;height:1100px";
  document.body.append(frame);
  const print = frame.contentWindow!;
  const doc = print.document;
  doc.title = pages[0]!.title;
  for (const page of pages) {
    const title = doc.createElement("h1");
    title.textContent = page.title;
    if (page !== pages[0]) title.style.breakBefore = "page";
    const body = doc.createElement("div");
    body.style.cssText = "white-space:pre-wrap;font:15px/1.6 system-ui;overflow-wrap:anywhere";
    body.textContent = asMarkdown(page);
    doc.body.append(title, body);
  }
  print.onafterprint = () => frame.remove();
  print.print();
}

export function ExportPages({ pages }: { pages: ArchivePage[] }) {
  const labels = useTranslation().t.workspace.docs;
  const [format, setFormat] = useState("json");
  const action = useMutation({
    mutationFn: async () => {
      switch (format) {
        case "pdf":
          return printNotes(pages);
        case "edn":
          return download(toEdn(pages), "roam.edn", "application/edn");
        case "roam":
          return download(JSON.stringify(roamPages(pages)), "roam.json");
        case "bundle":
          return download(await pack(pages), "megaui-bundle.json");
        case "md":
          for (const page of pages)
            download(asMarkdown(page), page.title.replaceAll("/", "_") + ".md", "text/markdown");
          return;
        default:
          return downloadPages(pages);
      }
    },
  });
  return (
    <>
      <select
        aria-label={labels.exportFormat}
        value={format}
        onChange={(e) => setFormat(e.target.value)}
      >
        <option value="json">MegaUI JSON</option>
        <option value="md">Markdown</option>
        <option value="roam">Roam JSON</option>
        <option value="edn">Roam EDN</option>
        <option value="bundle">{labels.bundle}</option>
        <option value="pdf">{labels.printPdf}</option>
      </select>
      <button type="button" disabled={action.isPending} onClick={() => action.mutate()}>
        {labels.exportPages}
      </button>
      {action.isError && <span role="alert">{labels.error}</span>}
    </>
  );
}

export function DocTransfer() {
  const { t } = useTranslation();
  const labels = t.workspace.docs;
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [pages, setPages] = useState<ArchivePage[]>([]);
  const [prefix, setPrefix] = useState("");
  const [invalid, setInvalid] = useState(false);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: async () =>
      megaPost<{ ids: string[] }>(
        ["docs", "import"],
        (await unpack(pages, attachments)).map((page) => ({ ...page, title: prefix + page.title })),
      ),
    onSuccess() {
      setPages([]);
      announceDocChange();
      void client.invalidateQueries({ queryKey: megaQueryKeys.docs() });
      void client.invalidateQueries({ queryKey: megaQueryKeys.titleIndex() });
      void client.invalidateQueries({ queryKey: megaQueryKeys.contentLinkGraph() });
    },
  });
  return (
    <details style={{ paddingInline: 24 }}>
      <summary>{labels.importPages}</summary>
      <div className={styles.bar}>
        <label>
          {labels.importInfo}{" "}
          <input
            type="file"
            multiple
            accept="application/json,.json,.edn,.md,.markdown"
            disabled={save.isPending}
            onChange={async (event) => {
              const files = Array.from(event.target.files ?? []);
              if (!files.length) return;
              event.target.value = "";
              setPages([]);
              save.reset();
              setInvalid(false);
              try {
                if (files.reduce((bytes, file) => bytes + file.size, 0) > 10 * 1024 * 1024)
                  throw Error("Files too large");
                const parsed: ArchivePage[] = [];
                const items = new Map<string, Attachment>();
                for (const file of files) {
                  const source = await file.text();
                  if (/\.(?:md|markdown)$/i.test(file.name))
                    parsed.push(markdownPage(file.name.replace(/\.[^.]+$/, ""), source));
                  else if (/\.edn$/i.test(file.name)) parsed.push(...fromEdn(source));
                  else {
                    parsed.push(...importPages(source));
                    const bundle = JSON.parse(source);
                    if (bundle.attachments) {
                      if (!Array.isArray(bundle.attachments) || bundle.attachments.length > 100)
                        throw Error("Invalid bundle");
                      for (const item of bundle.attachments) items.set(item.src, item);
                    }
                  }
                }
                setAttachments([...items.values()]);
                if (parsed.length > 100) throw new Error("Too many pages");
                setPages(parsed);
              } catch {
                setInvalid(true);
              }
            }}
          />
        </label>
        {pages.length > 0 && (
          <>
            <input
              aria-label={labels.prefix}
              placeholder={labels.prefix}
              value={prefix}
              onChange={(event) => setPrefix(event.target.value)}
            />
            <span>
              {attachments.length > 0 && (
                <span>
                  {labels.bundle} · {attachments.length} /{" "}
                </span>
              )}
              {pages.length} ·{" "}
              {pages
                .slice(0, 3)
                .map((page) => prefix + page.title)
                .join(" · ")}
            </span>
            <button type="button" disabled={save.isPending} onClick={() => save.mutate()}>
              {labels.importConfirm}
            </button>
            <button type="button" disabled={save.isPending} onClick={() => setPages([])}>
              {labels.cancelImport}
            </button>
          </>
        )}
        {(invalid || save.isError) && <p role="alert">{labels.importFailed}</p>}
        {save.isSuccess && (
          <p role="status">
            {labels.imported} · {save.data.ids.length}
          </p>
        )}
      </div>
    </details>
  );
}
