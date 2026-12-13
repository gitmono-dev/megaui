"use client";

import { useState } from "react";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { exportPages, importPages, type ArchivePage } from "@megaui/core";
import { megaPost, megaQueryKeys } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import { announceDocChange } from "./doc-discovery";
import styles from "./doc-tools.module.css";

export function downloadPages(pages: ArchivePage[]) {
  const url = URL.createObjectURL(new Blob([exportPages(pages)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "megaui-pages.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DocTransfer() {
  const { t } = useTranslation();
  const labels = t.workspace.docs;
  const [pages, setPages] = useState<ArchivePage[]>([]);
  const [prefix, setPrefix] = useState("");
  const [invalid, setInvalid] = useState(false);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      megaPost<{ ids: string[] }>(
        ["docs", "import"],
        pages.map((page) => ({ ...page, title: prefix + page.title })),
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
            accept="application/json,.json"
            disabled={save.isPending}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              event.target.value = "";
              setPages([]);
              save.reset();
              setInvalid(false);
              try {
                if (file.size > 10 * 1024 * 1024) throw new Error("File too large");
                const parsed = importPages(await file.text());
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
