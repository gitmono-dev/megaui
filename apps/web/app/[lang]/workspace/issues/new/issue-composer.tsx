"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  Circle,
  CircleDashed,
  CircleDot,
  CircleGauge,
  Paperclip,
} from "lucide-react";
import { useRef, useState } from "react";

import { ISSUE_WORKFLOW_STATUSES, type Issue, type IssuePropertiesInput } from "@megaui/core";
import { Popover, PopoverContent, PopoverTrigger } from "@megaui/ui";
import { megaPost, megaQueryKeys } from "@megaui/ui/query";
import { ShellAvatar } from "@megaui/ui/shell";

import { accountAvatarName } from "@/app/[lang]/workspace/account-avatar-name";
import { RoamComposer, type RoamComposerHandle } from "@/components/roam-composer";
import { useTranslation } from "@/hooks/use-translation";
import { authClient } from "@/lib/auth-client";
import { selfDisplayName } from "@/lib/self-display-name";
import { IssueProperties } from "./issue-properties";
import styles from "./issue-composer.module.css";

const STATUS_ICONS = {
  backlog: CircleDot,
  todo: CircleDashed,
  in_progress: Circle,
  in_review: CircleGauge,
};

export function IssueComposer({ listQuery }: { listQuery: string }) {
  const { locale, t } = useTranslation();
  const router = useRouter();
  const client = useQueryClient();
  const { data: session } = authClient.useSession();
  const list = `/${locale}/workspace/issues`;
  const back = listQuery ? `${list}?q=${encodeURIComponent(listQuery)}` : list;
  const labels = t.workspace.issues.create;

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [bodyJson, setBodyJson] = useState<string | undefined>(undefined);
  const [properties, setProperties] = useState<IssuePropertiesInput>({});
  const [createMore, setCreateMore] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const StatusIcon = STATUS_ICONS[properties.workflowStatus ?? "backlog"];
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(false);

  const composerRef = useRef<RoamComposerHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const displayName = selfDisplayName(session?.user) ?? t.workspace.nav.currentUser;
  const headingText = labels.heading;
  const addTitleLabel = labels.addTitle;
  const addDescLabel = labels.addDescription;
  const titlePlaceholder = labels.shortTitlePlaceholder;
  const createBtnLabel = labels.createButton;

  async function uploadFiles(files: FileList | File[]) {
    if (!files.length || uploading) return;
    setUploading(true);
    setUploadError(false);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.set("file", file);
        const response = await fetch("/api/upload?purpose=attachment", {
          method: "POST",
          body: form,
        });
        if (!response.ok) throw new Error("upload failed");
        const result = (await response.json()) as { data?: { url?: string } };
        if (!result.data?.url || !/^https?:\/\//i.test(result.data.url)) {
          throw new Error("invalid upload response");
        }
        const safeName = file.name
          .replaceAll("[", " ")
          .replaceAll("]", " ")
          .replace(/[\\\n\r]/g, " ");
        const encodedUrl = encodeURI(result.data.url).replace(/[()]/g, (c) =>
          c === "(" ? "%28" : "%29",
        );
        if (file.type.startsWith("image/")) {
          composerRef.current?.insertImage(encodedUrl, safeName);
        } else {
          composerRef.current?.insertLink(safeName, encodedUrl);
        }
      }
    } catch {
      setUploadError(true);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const create = useMutation({
    mutationFn: () => {
      const payload = composerRef.current?.readPayload();
      const finalBody = (payload?.markdown ?? body).trim() || undefined;
      const finalJson = payload?.isEmpty ? undefined : (payload?.lexicalJson ?? bodyJson);
      const { issueType, milestoneTitle, ...restProps } = properties;
      return megaPost<Issue>("issues", {
        title: title.trim(),
        ...(finalBody ? { body: finalBody } : {}),
        ...(finalJson ? { bodyJson: finalJson } : {}),
        ...restProps,
        ...(issueType ? { issueType } : {}),
        ...(milestoneTitle ? { milestoneTitle } : {}),
      });
    },
    onSuccess: (issue) => {
      void client.invalidateQueries({ queryKey: megaQueryKeys.issues() });
      void client.invalidateQueries({ queryKey: megaQueryKeys.home() });
      void client.invalidateQueries({ queryKey: ["issue-property-options"] });
      if (createMore) {
        setTitle("");
        setBody("");
        setBodyJson(undefined);
        composerRef.current?.clear();
        setProperties({});
        create.reset();
      } else {
        router.replace(`${list}/${issue.publicId ?? issue.number}`);
      }
    },
  });

  const saving = create.isPending || create.isSuccess || uploading;

  return (
    <main className={styles.page} data-mega-issues="create">
      <Link className={styles.back} href={back}>
        <ChevronLeft aria-hidden="true" size={15} />
        {t.workspace.issues.detail.backToList}
      </Link>

      <header className={styles.headerRow}>
        <span className={styles.headerAvatar}>
          <ShellAvatar
            image={session?.user?.image}
            initials={accountAvatarName(displayName)}
            size={36}
          />
        </span>
        <h1>{headingText}</h1>
      </header>

      <form
        className={styles.form}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && title.trim() && !saving) {
            event.preventDefault();
            create.mutate();
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (title.trim() && !saving) create.mutate();
        }}
      >
        <div className={styles.mainColumn}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel} htmlFor="issue-title">
              {addTitleLabel}
              <span aria-hidden="true" className={styles.requiredMark}>
                *
              </span>
            </label>
            <div className={styles.titleInput}>
              <Popover onOpenChange={setStatusOpen} open={statusOpen}>
                <PopoverTrigger asChild>
                  <button
                    aria-label={`${labels.status}: ${labels.statuses[properties.workflowStatus ?? "backlog"]}`}
                    className={styles.statusTrigger}
                    disabled={saving}
                    type="button"
                  >
                    <StatusIcon aria-hidden="true" size={16} />
                    <ChevronDown aria-hidden="true" size={13} />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className={styles.statusPopup}>
                  <h2>{labels.status}</h2>
                  {ISSUE_WORKFLOW_STATUSES.map((status) => {
                    const Icon = STATUS_ICONS[status];
                    return (
                      <button
                        aria-pressed={(properties.workflowStatus ?? "backlog") === status}
                        key={status}
                        onClick={() => {
                          setProperties((current) => ({ ...current, workflowStatus: status }));
                          setStatusOpen(false);
                        }}
                        type="button"
                      >
                        <span className={styles.statusCheck}>
                          {(properties.workflowStatus ?? "backlog") === status ? (
                            <Check aria-hidden="true" size={14} />
                          ) : null}
                        </span>
                        <Icon aria-hidden="true" className={styles.statusIcon} size={15} />
                        {labels.statuses[status]}
                      </button>
                    );
                  })}
                </PopoverContent>
              </Popover>
              <input
                data-mega-issues="new-title"
                id="issue-title"
                onChange={(event) => setTitle(event.target.value)}
                placeholder={titlePlaceholder}
                required
                value={title}
              />
            </div>
          </div>

          <div className={`${styles.fieldGroup} ${styles.descriptionGroup}`}>
            <label className={styles.fieldLabel} htmlFor="issue-description">
              {addDescLabel}
            </label>
            <div
              className={styles.editor}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                if (event.dataTransfer.files.length) {
                  event.preventDefault();
                  void uploadFiles(event.dataTransfer.files);
                }
              }}
              onPaste={(event) => {
                if (event.clipboardData.files.length) {
                  event.preventDefault();
                  void uploadFiles(event.clipboardData.files);
                }
              }}
            >
              <div className={styles.editorSurface}>
                <RoamComposer
                  aria-label={labels.descriptionLabel}
                  bodyJson={bodyJson}
                  compact
                  composerRef={composerRef}
                  data-mega-issues="new-body"
                  disabled={create.isPending || create.isSuccess}
                  id="issue-description"
                  minHeight={220}
                  onChangePayload={(payload) => {
                    setBody(payload.markdown);
                    setBodyJson(payload.lexicalJson);
                  }}
                  onSend={() => {
                    if (title.trim() && !saving) create.mutate();
                  }}
                  placeholder={labels.descriptionPlaceholder}
                  sendMode="mod-enter"
                  value={body}
                />
              </div>
              <div className={styles.attachment}>
                <input
                  hidden
                  multiple
                  onChange={(event) => {
                    if (event.target.files) void uploadFiles(event.target.files);
                  }}
                  ref={fileInput}
                  type="file"
                />
                <button
                  disabled={saving}
                  onClick={() => fileInput.current?.click()}
                  type="button"
                >
                  <Paperclip aria-hidden="true" size={14} />
                  {uploading ? labels.uploading : labels.attach}
                </button>
                {uploadError ? (
                  <span className={styles.error} role="alert">
                    {labels.uploadFailed}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {create.isError ? (
            <p className={styles.error} role="alert">
              {labels.failed}
            </p>
          ) : null}

          <div className={styles.actions}>
            <label className={styles.createMore}>
              <input
                checked={createMore}
                onChange={(event) => setCreateMore(event.target.checked)}
                type="checkbox"
              />
              {labels.createMore}
            </label>
            <button
              className={styles.cancelBtn}
              disabled={saving}
              onClick={() => router.replace(back)}
              type="button"
            >
              {labels.cancel}
            </button>
            <button
              className={styles.submitBtn}
              data-mega-issues="new-submit"
              disabled={saving || !title.trim()}
              type="submit"
            >
              {saving ? labels.submitting : createBtnLabel}
              <span aria-hidden="true" className={styles.kbdHint}>
                ⌘↵
              </span>
            </button>
          </div>
        </div>

        <IssueProperties
          disabled={saving}
          onChange={(patch) => setProperties((current) => ({ ...current, ...patch }))}
          value={properties}
        />
      </form>
    </main>
  );
}
