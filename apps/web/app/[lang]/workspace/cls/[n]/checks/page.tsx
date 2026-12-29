// megaui-only (WA-10 / CLB-33): CL Checks page with real Orion2 tasks,
// stable browser-side Idempotency-Key build controls, auto-polling, and live SSE logs.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, MinusCircle, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { CIStatus } from "@megaui/core";
import type { Mega2Condition } from "@megaui/engine";
import { MegaApiError, megaFetch, megaGet, megaQueryKeys } from "@megaui/ui/query";

import { WorkspaceLoading } from "@/app/[lang]/workspace/components/workspace-loading";
import { useTranslation } from "@/hooks/use-translation";
import { clBuildTag, type ScorpioWorkerState } from "@/lib/cl-build";
import { useCurrentCL } from "../cl-route";
import { BuildLogViewer } from "./components/build-log-viewer";

import shared from "../cl-subpage.module.css";
import styles from "./checks.module.css";

const statusIcons = {
  passing: CheckCircle2,
  failing: XCircle,
  running: Clock,
  queued: Clock,
  skipped: MinusCircle,
  empty: MinusCircle,
};

interface OrionTaskSummary {
  readonly task_id: string;
  readonly attempt_id: string;
  readonly status: "pending" | "leased" | "running" | "succeeded" | "failed" | "cancelled";
  readonly targets?: readonly string[];
  readonly source?: {
    readonly commit_sha?: string;
    readonly cl_link?: string;
    readonly head_revision?: number;
  };
  readonly created_at?: string;
  readonly updated_at?: string;
}

interface ChecksView {
  pipeline: readonly { id: string; name: string; status: CIStatus }[];
  runner: string;
  queuedAt?: string;
  checks: readonly {
    id: string;
    name: string;
    status: CIStatus;
    matrix?: string;
    durationSeconds?: number;
    logCount?: number;
    passedCount?: number;
  }[];
  logTail: readonly unknown[];
  benchmarks: readonly unknown[];
  clLink?: string;
  headCommit?: string;
  headRevision?: number;
  repoPath?: string;
  scorpioWorker?: ScorpioWorkerState;
  mergeBoxCi?: Mega2Condition | null;
  latestTask?: OrionTaskSummary | null;
  tasks?: readonly OrionTaskSummary[];
}

const ACTIVE_POLL_INTERVAL_MS = 3000;

function generateOrionIdempotencyKey(action: "trigger" | "retry"): string {
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `ui-${action}-${randomPart}`.slice(0, 128);
}

function isTaskActive(task: OrionTaskSummary | null | undefined): boolean {
  if (!task) return false;
  return task.status === "pending" || task.status === "leased" || task.status === "running";
}

function currentMergeCi(view: ChecksView): Mega2Condition["result"] | null {
  const ci = view.mergeBoxCi;
  if (!view.scorpioWorker || !ci) return null;
  const task = view.latestTask;
  // Orion can finish before the signed callback reaches Mega2. A previous
  // attempt (even on the same commit) cannot satisfy the current check.
  if (
    !task || !view.headCommit || !view.headRevision ||
    ci.commit_id !== view.headCommit || ci.head_revision !== view.headRevision ||
    ci.ci_task_id !== task.task_id || ci.ci_attempt_id !== task.attempt_id ||
    isTaskActive(task) || ci.raw_status === "PENDING" || ci.raw_status === "RUNNING" ||
    (ci.result === "PASSED" && task.status !== "succeeded")
  ) return "PENDING";
  return ci.result;
}

function shortBuildId(id: string): string {
  return id.replace(/^(?:att|task)-([a-f0-9]{8})[a-f0-9]{24}$/, "$1");
}

function formatDuration(seconds: number | undefined): string {
  if (seconds == null) return "—";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem ? `${minutes}m ${rem}s` : `${minutes}m`;
}

function heroTitle(
  status: CIStatus | "empty",
  labels: { allPassed: string; inProgress: string; someFailed: string },
): string {
  if (status === "passing") return labels.allPassed;
  if (status === "failing") return labels.someFailed;
  return labels.inProgress;
}

function aggregateStatus(checks: ChecksView["checks"]): CIStatus | "empty" {
  if (checks.length === 0) return "empty";
  if (checks.some((check) => check.status === "failing")) return "failing";
  if (checks.some((check) => check.status === "running" || check.status === "queued")) return "running";
  // All-skipped is not green (Bugbot R54): do not map to `passing`.
  if (checks.every((check) => check.status === "skipped")) return "skipped";
  if (checks.every((check) => check.status === "passing" || check.status === "skipped")) return "passing";
  return "running";
}

export default function CLChecksPage() {
  const cl = useCurrentCL();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const checksText = t.workspace.clDetail.checks;
  const clNumber = cl.number;

  // Stable browser-side Idempotency-Key store bound to `{ action, commitSha/taskId }`:
  // reused across network/transient retries; rotated only on success or binding change.
  const idempotencyKeysRef = useRef<Map<string, string>>(new Map());
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);
  const [observedAttempts, setObservedAttempts] = useState<
    readonly { readonly attemptId: string; readonly status: string }[]
  >([]);
  const [actionError, setActionError] = useState<string | null>(null);

  const recordObservedAttempt = (attemptId: string | undefined, status: string) => {
    if (!attemptId) return;
    setObservedAttempts((prev) => {
      const existingIdx = prev.findIndex((item) => item.attemptId === attemptId);
      if (existingIdx >= 0) {
        if (prev[existingIdx]!.status === status) return prev;
        const copy = [...prev];
        copy[existingIdx] = { attemptId, status };
        return copy;
      }
      return [{ attemptId, status }, ...prev];
    });
  };

  const getOrCreateStableKey = (
    action: "trigger" | "retry",
    bindingToken: string,
  ): string => {
    const scopeKey = `${action}:${bindingToken}`;
    const existing = idempotencyKeysRef.current.get(scopeKey);
    if (existing) return existing;
    const created = generateOrionIdempotencyKey(action);
    idempotencyKeysRef.current.set(scopeKey, created);
    return created;
  };

  const rotateStableKey = (action: "trigger" | "retry", bindingToken: string) => {
    idempotencyKeysRef.current.delete(`${action}:${bindingToken}`);
  };

  const checksQuery = useQuery({
    queryKey: megaQueryKeys.clChecks(clNumber),
    queryFn: () => megaGet<ChecksView>(["cls", String(clNumber), "checks"]),
    retry: (count, error) => !(error instanceof MegaApiError && error.status === 404) && count < 2,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      const hasActiveCheck = data.checks.some(
        (check) => check.status === "queued" || check.status === "running",
      );
      if (hasActiveCheck || isTaskActive(data.latestTask)) return ACTIVE_POLL_INTERVAL_MS;
      return data.scorpioWorker ? 15_000 : false;
    },
  });

  const latestAttemptId = checksQuery.data?.latestTask?.attempt_id ?? null;
  const latestHeadRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const data = checksQuery.data;
    if (!data) return;
    const entries: { readonly attemptId: string; readonly status: string }[] = [];
    if (data.latestTask?.attempt_id) {
      entries.push({ attemptId: data.latestTask.attempt_id, status: data.latestTask.status });
    }
    for (const task of data.tasks ?? []) {
      if (task.attempt_id) {
        entries.push({ attemptId: task.attempt_id, status: task.status });
      }
    }
    if (entries.length === 0) return;
    setObservedAttempts((prev) => {
      const merged = new Map<string, string>();
      for (const entry of entries) {
        if (!merged.has(entry.attemptId)) {
          merged.set(entry.attemptId, entry.status);
        }
      }
      for (const item of prev) {
        if (!merged.has(item.attemptId)) {
          merged.set(item.attemptId, item.status);
        }
      }
      const next = [...merged.entries()].map(([attemptId, status]) => ({ attemptId, status }));
      if (
        next.length === prev.length &&
        next.every((n, idx) => prev[idx]?.attemptId === n.attemptId && prev[idx]?.status === n.status)
      ) {
        return prev;
      }
      return next;
    });
  }, [checksQuery.data]);

  useEffect(() => {
    const data = checksQuery.data;
    if (!data) return;
    const head = `${data.clLink ?? clNumber}:${data.headRevision ?? ""}:${data.headCommit ?? ""}`;
    if (latestHeadRef.current !== undefined && head !== latestHeadRef.current) {
      // A revision can change even if a later push returns to the same SHA.
      for (const key of [...idempotencyKeysRef.current.keys()]) {
        if (key.startsWith("trigger:")) {
          idempotencyKeysRef.current.delete(key);
        }
      }
      setSelectedAttemptId(null);
    }
    latestHeadRef.current = head;
  }, [checksQuery.data, clNumber]);

  const triggerMutation = useMutation({
    mutationFn: async ({ bindingToken, tag }: { bindingToken: string; tag?: string }) => {
      const idempotencyKey = getOrCreateStableKey("trigger", bindingToken);
      return megaFetch<{ readonly attempt_id?: string; readonly status?: string }>(
        ["cls", String(clNumber), "checks", "trigger"],
        {
          method: "POST",
          headers: {
            "Idempotency-Key": idempotencyKey,
            ...(tag ? { "If-Match": tag } : {}),
          },
          body: JSON.stringify({}),
        },
      );
    },
    onSuccess: (data, { bindingToken }) => {
      setActionError(null);
      rotateStableKey("trigger", bindingToken);
      recordObservedAttempt(data?.attempt_id, data?.status ?? "accepted");
      setSelectedAttemptId(data?.attempt_id ?? null);
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.clChecks(clNumber) });
    },
    onError: (error) => {
      if (error instanceof MegaApiError && error.status === 412) {
        setActionError(checksText.controls.headChanged);
        void queryClient.invalidateQueries({ queryKey: megaQueryKeys.clChecks(clNumber) });
        return;
      }
      setActionError(error instanceof Error ? error.message : String(error));
    },
  });

  const retryMutation = useMutation({
    mutationFn: async (taskId: string) => {
      const idempotencyKey = getOrCreateStableKey("retry", taskId);
      return megaFetch<{ readonly attempt_id?: string; readonly status?: string }>(
        ["orion", "tasks", taskId, "retry"],
        {
          method: "POST",
          headers: { "Idempotency-Key": idempotencyKey },
        },
      );
    },
    onSuccess: (data, taskId) => {
      setActionError(null);
      rotateStableKey("retry", taskId);
      recordObservedAttempt(data?.attempt_id, data?.status ?? "accepted");
      setSelectedAttemptId(data?.attempt_id ?? null);
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.clChecks(clNumber) });
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : String(error));
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (taskId: string) =>
      megaFetch<unknown>(["orion", "tasks", taskId, "cancel"], {
        method: "POST",
      }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: megaQueryKeys.clChecks(clNumber) });
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : String(error));
    },
  });

  if (checksQuery.isPending) {
    return (
      <section className={shared.stack} aria-busy="true" data-mega-cls="checks">
        <WorkspaceLoading label={checksText.loading} />
      </section>
    );
  }

  if (checksQuery.isError) {
    return (
      <section className={shared.stack} data-mega-cls="checks">
        <div className={shared.errorBar} role="alert">
          <span>{checksText.error}</span>
          <button data-mega-cls="retry" onClick={() => void checksQuery.refetch()} type="button">
            {checksText.retry}
          </button>
        </div>
      </section>
    );
  }

  const view = checksQuery.data;
  const status = aggregateStatus(view.checks);
  const ok = view.checks.filter((check) => check.status === "passing").length;
  const skipped = view.checks.filter((check) => check.status === "skipped").length;
  const totalDuration = view.checks.reduce((sum, check) => sum + (check.durationSeconds ?? 0), 0);

  const hasOrionContext = Boolean(
    view.clLink || view.latestTask || (view.tasks && view.tasks.length > 0),
  );
  const latestTask = view.latestTask ?? null;
  const mergeCi = currentMergeCi(view);
  const revisions = new Map(
    (view.tasks ?? []).map((task) => [task.attempt_id, task.source?.head_revision]),
  );
  // A null latestTask explicitly means the current revision has no build.
  // Older responses with no such field keep their previous selection behavior.
  const activeAttemptId = selectedAttemptId ?? latestAttemptId ??
    (view.latestTask === undefined ? view.tasks?.[0]?.attempt_id : null) ?? null;
  const historical = selectedAttemptId && selectedAttemptId !== latestAttemptId &&
    observedAttempts.some((entry) => entry.attemptId === selectedAttemptId);
  const selectedRevision = selectedAttemptId ? revisions.get(selectedAttemptId) : null;
  const logLabels = historical && selectedAttemptId
    ? {
        ...checksText.liveLog,
        title: checksText.liveLog.historyTitle.replace(
          "{attempt}",
          (selectedRevision ? `r${selectedRevision} · ` : "") + shortBuildId(selectedAttemptId),
        ),
      }
    : checksText.liveLog;
  const triggerBindingToken = `${view.headCommit ?? ""}:${view.headRevision ?? ""}:${view.clLink ?? clNumber}`;
  const tag = view.headCommit && view.headRevision !== undefined
    ? clBuildTag(view.headRevision, view.headCommit)
    : undefined;
  const anyActionPending =
    triggerMutation.isPending || retryMutation.isPending || cancelMutation.isPending;

  const StatusIcon = statusIcons[status];

  return (
    <section className={shared.stack} data-mega-cls="checks">
      <header className={shared.panel} data-mega-cls="checks-hero" data-status={status}>
        <div className={styles.heroTop}>
          <span className={styles.icon}><StatusIcon aria-hidden="true" size={18} /></span>
          <div>
            <h2>{heroTitle(status, checksText.hero)}</h2>
            <p className={styles.summary} data-mega-cls={view.checks.length === 0 ? "checks-empty" : undefined}>
              {checksText.hero.summary
                .replace("{ok}", String(ok))
                .replace("{total}", String(view.checks.length))
                .replace("{skipped}", String(skipped))
                .replace("{duration}", status === "empty" ? "—" : formatDuration(totalDuration))}
            </p>
          </div>
        </div>
        <p className={styles.runner}>
          {checksText.hero.kvRunner}: {view.runner || "—"}
          {view.queuedAt ? ` · ${checksText.hero.kvQueued}: ${view.queuedAt}` : ""}
        </p>
      </header>

      {hasOrionContext ? (
        <section className={shared.panel} data-mega-cls="orion-controls">
          <div className={shared.panelHeader}>
            <h3 className={shared.panelTitle}>{checksText.controls.title}</h3>
            <div className={styles.actions}>
              <button
                data-mega-cls="trigger-build"
                disabled={anyActionPending}
                onClick={() => triggerMutation.mutate({ bindingToken: triggerBindingToken, tag })}
                type="button"
              >
                {triggerMutation.isPending ? checksText.controls.submitting : checksText.controls.triggerBuild}
              </button>
              {latestTask ? (
                <button
                  data-mega-cls="retry-build"
                  disabled={anyActionPending || isTaskActive(latestTask)}
                  onClick={() => retryMutation.mutate(latestTask.task_id)}
                  type="button"
                >
                  {retryMutation.isPending ? checksText.controls.submitting : checksText.controls.retryBuild}
                </button>
              ) : null}
              {latestTask && isTaskActive(latestTask) ? (
                <button
                  data-mega-cls="cancel-build"
                  disabled={anyActionPending}
                  onClick={() => cancelMutation.mutate(latestTask.task_id)}
                  type="button"
                >
                  {cancelMutation.isPending ? checksText.controls.submitting : checksText.controls.cancelBuild}
                </button>
              ) : null}
            </div>
          </div>
          <div className={`${shared.panelBody} ${styles.taskBody}`}>
            {view.scorpioWorker ? (
              <div
                className={styles.buildSource}
                data-mega-cls="scorpio-worker"
                data-state={view.scorpioWorker}
              >
                <strong>ScorpioFS → Buck2</strong>
                <span>{checksText.controls.worker[view.scorpioWorker]}</span>
                {mergeCi ? (
                  <span
                    className={styles.mergeCi}
                    data-mega-cls="scorpio-merge-ci"
                    data-result={mergeCi}
                    role="status"
                  >
                    {checksText.controls.mergeCi[mergeCi]}
                  </span>
                ) : null}
                {tag ? (
                  <code title={view.headCommit}>
                    {view.repoPath} · r{view.headRevision} · {view.headCommit?.slice(0, 12)}
                  </code>
                ) : null}
              </div>
            ) : null}
            <p
              className={styles.taskMeta}
              data-mega-cls="orion-task-meta"
              title={latestTask ? `${latestTask.task_id} · ${latestTask.attempt_id}` : undefined}
            >
              {latestTask
                ? checksText.controls.taskMeta
                    .replace("{taskId}", shortBuildId(latestTask.task_id))
                    .replace("{attemptId}", shortBuildId(latestTask.attempt_id))
                    .replace("{status}", latestTask.status)
                : checksText.controls.noTaskYet}
            </p>
            {actionError ? (
              <p data-mega-cls="orion-action-error" className={shared.errorBar} role="alert">
                {checksText.controls.actionError.replace("{message}", actionError)}
              </p>
            ) : null}
            {observedAttempts.length > 1 || (!latestTask && observedAttempts.length > 0) ? (
              <div data-mega-cls="orion-task-history" className={styles.history}>
                <span className={shared.muted}>{checksText.controls.attemptHistory}:</span>
                {observedAttempts.map((entry) => (
                  <button
                    aria-pressed={entry.attemptId === activeAttemptId}
                    data-active={entry.attemptId === activeAttemptId ? "true" : undefined}
                    data-attempt-id={entry.attemptId}
                    title={entry.attemptId}
                    data-mega-cls="select-attempt"
                    key={entry.attemptId}
                    onClick={() => setSelectedAttemptId(entry.attemptId)}
                    type="button"
                  >
                    {revisions.get(entry.attemptId) !== undefined && `r${revisions.get(entry.attemptId)} · `}
                    {shortBuildId(entry.attemptId)} · {entry.status}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {status === "failing" ? (
        <p data-mega-cls="checks-failed" className={shared.errorBar} role="status">
          {checksText.hero.someFailed}
        </p>
      ) : null}

      <div className={shared.panel}>
        <div className={styles.tableWrap}>
          <table data-mega-cls="checks-table" className={styles.table}>
            <thead>
              <tr>
                <th>{checksText.table.check}</th>
                <th>{checksText.table.matrix}</th>
                <th>{checksText.table.duration}</th>
                <th>{checksText.table.logs}</th>
              </tr>
            </thead>
            <tbody>
              {view.checks.map((check) => (
                <tr data-mega-cls="check-row" data-status={check.status} key={check.id}>
                  <td>
                    <span className={styles.checkName} aria-label={checksText.table.statusAriaLabel.replace("{status}", check.status)}>
                      {check.name}
                    </span>
                  </td>
                  <td>{check.matrix ?? "—"}</td>
                  <td>{formatDuration(check.durationSeconds)}</td>
                  <td>
                    {check.passedCount != null ? (
                      <span className={shared.pill} data-tone="success">
                        {checksText.table.passPill.replace("{count}", String(check.passedCount))}
                      </span>
                    ) : (
                      check.logCount ?? "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {hasOrionContext && activeAttemptId ? (
        <BuildLogViewer key={activeAttemptId} attemptId={activeAttemptId} labels={logLabels} />
      ) : null}
    </section>
  );
}
