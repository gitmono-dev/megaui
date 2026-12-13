"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Shuffle } from "lucide-react";
import { useState, type FormEvent } from "react";

import type { IssueMetadataCatalog } from "@megaui/core";
import { getTranslation, type SupportedLocale } from "@megaui/i18n";
import { MegaApiError, megaDelete, megaGet, megaPatch, megaPost } from "@megaui/ui/query";

import { useTranslation } from "@/hooks/use-translation";
import styles from "../admin.module.css";

type IssueMetadataTab = "labels" | "types" | "priorities" | "projects" | "milestones";

const TAB_ORDER: readonly IssueMetadataTab[] = [
  "labels",
  "types",
  "priorities",
  "projects",
  "milestones",
];

const SWATCH_COLORS = [
  "#106ba3",
  "#1a7f37",
  "#cf222e",
  "#9a6700",
  "#8250df",
  "#57606a",
] as const;

function SwatchPicker({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
}) {
  const { t } = useTranslation();
  const random = t.workspace.admin.issues.randomColor;
  return (
    <div className={styles.colorRow}>
      {SWATCH_COLORS.map((hex) => (
        <button
          aria-label={`${label} ${hex}`}
          className={styles.swatch}
          data-selected={value.toLowerCase() === hex ? "true" : undefined}
          key={hex}
          onClick={() => onChange(hex)}
          style={{ background: hex }}
          type="button"
        />
      ))}
      <input
        aria-label={label}
        className={styles.colorInput}
        onChange={(event) => onChange(event.target.value)}
        type="color"
        value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#106ba3"}
      />
      <button type="button" aria-label={random} title={random} className={styles.btnGhost}
        onClick={() => {
          const current = Number.parseInt(value.slice(1), 16) || 0;
          const next = (current + 1 + Math.floor(Math.random() * 0xffffff)) % 0x1000000;
          onChange("#" + next.toString(16).padStart(6, "0"));
        }}>
        <Shuffle size={14} aria-hidden />{random}
      </button>
    </div>
  );
}

export function IssueMetadataPanel({ locale }: { readonly locale: SupportedLocale }) {
  const t = getTranslation(locale);
  const labels = t.workspace.admin.issues;
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<IssueMetadataTab>("labels");
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Create form fields (shared / switched per tab)
  const [createKey, setCreateKey] = useState("");
  const [createName, setCreateName] = useState("");
  const [createColor, setCreateColor] = useState<string>("#106ba3");
  const [createDescription, setCreateDescription] = useState("");
  const [createOrder, setCreateOrder] = useState("0");
  const [createRank, setCreateRank] = useState("2");
  const [createDefault, setCreateDefault] = useState(false);
  const [createProjectStatus, setCreateProjectStatus] = useState<"active" | "archived">("active");
  const [createDueDate, setCreateDueDate] = useState("");
  const [createMilestoneState, setCreateMilestoneState] = useState<"open" | "closed">("open");

  // Edit row fields
  const [editKey, setEditKey] = useState("");
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState<string>("#106ba3");
  const [editDescription, setEditDescription] = useState("");
  const [editOrder, setEditOrder] = useState("0");
  const [editRank, setEditRank] = useState("2");
  const [editDefault, setEditDefault] = useState(false);
  const [editProjectStatus, setEditProjectStatus] = useState<"active" | "archived">("active");
  const [editDueDate, setEditDueDate] = useState("");
  const [editMilestoneState, setEditMilestoneState] = useState<"open" | "closed">("open");

  const catalogQuery = useQuery({
    queryKey: ["system-admin", "issue-metadata"],
    queryFn: () => megaGet<IssueMetadataCatalog>(["system-admin", "issue-metadata"]),
  });

  const invalidateMetadata = () => {
    void queryClient.invalidateQueries({ queryKey: ["system-admin", "issue-metadata"] });
    void queryClient.invalidateQueries({ queryKey: ["issue-property-options"] });
  };

  const resetCreateForm = () => {
    setCreateKey("");
    setCreateName("");
    setCreateColor("#106ba3");
    setCreateDescription("");
    setCreateOrder("0");
    setCreateRank("2");
    setCreateDefault(false);
    setCreateProjectStatus("active");
    setCreateDueDate("");
    setCreateMilestoneState("open");
  };

  const switchTab = (tab: IssueMetadataTab) => {
    setActiveTab(tab);
    setEditingId(null);
    setError(null);
    resetCreateForm();
  };

  const createMutation = useMutation({
    mutationFn: (payload: { tab: IssueMetadataTab; body: Record<string, unknown> }) =>
      megaPost(["system-admin", "issue-metadata", payload.tab], payload.body),
    onMutate: () => setError(null),
    onSuccess: () => {
      resetCreateForm();
      invalidateMetadata();
    },
    onError: (err) => {
      setError(err instanceof MegaApiError ? err.message : labels.saveError);
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { tab: IssueMetadataTab; id: string; body: Record<string, unknown> }) =>
      megaPatch(["system-admin", "issue-metadata", payload.tab, payload.id], payload.body),
    onMutate: () => setError(null),
    onSuccess: () => {
      setEditingId(null);
      invalidateMetadata();
    },
    onError: (err) => {
      setError(err instanceof MegaApiError ? err.message : labels.saveError);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (payload: { tab: IssueMetadataTab; id: string }) =>
      megaDelete(["system-admin", "issue-metadata", payload.tab, payload.id]),
    onMutate: () => setError(null),
    onSuccess: () => {
      setEditingId(null);
      invalidateMetadata();
    },
    onError: (err) => {
      setError(err instanceof MegaApiError ? err.message : labels.saveError);
    },
  });

  const busy = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    const orderNum = Number.parseInt(createOrder, 10);
    const rankNum = Number.parseInt(createRank, 10);

    if (activeTab === "labels") {
      createMutation.mutate({
        tab: "labels",
        body: {
          name: createName.trim(),
          color: createColor,
          description: createDescription.trim(),
          sortOrder: Number.isNaN(orderNum) ? 0 : orderNum,
        },
      });
    } else if (activeTab === "types") {
      createMutation.mutate({
        tab: "types",
        body: {
          key: createKey.trim(),
          name: createName.trim(),
          color: createColor,
          description: createDescription.trim(),
          sortOrder: Number.isNaN(orderNum) ? 0 : orderNum,
        },
      });
    } else if (activeTab === "priorities") {
      createMutation.mutate({
        tab: "priorities",
        body: {
          key: createKey.trim(),
          name: createName.trim(),
          color: createColor,
          description: createDescription.trim(),
          rank: Number.isNaN(rankNum) ? 2 : rankNum,
          isDefault: createDefault,
        },
      });
    } else if (activeTab === "projects") {
      createMutation.mutate({
        tab: "projects",
        body: {
          name: createName.trim(),
          color: createColor,
          description: createDescription.trim(),
          status: createProjectStatus,
          sortOrder: Number.isNaN(orderNum) ? 0 : orderNum,
        },
      });
    } else {
      createMutation.mutate({
        tab: "milestones",
        body: {
          title: createName.trim(),
          description: createDescription.trim(),
          dueDate: createDueDate.trim() ? createDueDate.trim() : null,
          state: createMilestoneState,
        },
      });
    }
  };

  const catalog = catalogQuery.data;

  return (
    <main className={styles.pageMain} data-mega-admin="issues">
      <header className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>{labels.title}</h1>
          <p className={styles.pageSubtitle}>{labels.description}</p>
        </div>
      </header>

      <div aria-label={labels.title} className={styles.tabBar} role="tablist">
        {TAB_ORDER.map((tab) => (
          <button
            aria-selected={activeTab === tab}
            className={styles.tabBtn}
            data-mega-admin-issues-tab={tab}
            key={tab}
            onClick={() => switchTab(tab)}
            role="tab"
            type="button"
          >
            {labels.tabs[tab]}
          </button>
        ))}
      </div>

      {error ? (
        <p className={styles.alertError} role="alert">
          {error}
        </p>
      ) : null}

      <section className={styles.card}>
        <form className={styles.formGrid} data-mega-admin-issues="create-form" onSubmit={handleCreateSubmit}>
          {(activeTab === "types" || activeTab === "priorities") ? (
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{labels.fields.key}</span>
              <input
                className={styles.input}
                data-mega-admin-issues="create-key"
                name="key"
                onChange={(event) => setCreateKey(event.target.value)}
                placeholder={activeTab === "types" ? "bug" : "P1"}
                required
                value={createKey}
              />
            </label>
          ) : null}

          <label className={styles.field}>
            <span className={styles.fieldLabel}>
              {activeTab === "milestones" ? labels.fields.title : labels.fields.name}
            </span>
            <input
              className={styles.input}
              data-mega-admin-issues="create-name"
              name="name"
              onChange={(event) => setCreateName(event.target.value)}
              required
              value={createName}
            />
          </label>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>{labels.fields.description}</span>
            <input
              className={styles.input}
              data-mega-admin-issues="create-description"
              name="description"
              onChange={(event) => setCreateDescription(event.target.value)}
              value={createDescription}
            />
          </label>

          {activeTab !== "milestones" ? (
            <div className={styles.field}>
              <span className={styles.fieldLabel}>{labels.fields.color}</span>
              <SwatchPicker
                label={labels.fields.color}
                onChange={setCreateColor}
                value={createColor}
              />
            </div>
          ) : (
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{labels.fields.dueDate}</span>
              <input
                className={styles.input}
                data-mega-admin-issues="create-due-date"
                onChange={(event) => setCreateDueDate(event.target.value)}
                type="date"
                value={createDueDate}
              />
            </label>
          )}

          {activeTab === "priorities" ? (
            <>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{labels.fields.rank}</span>
                <input
                  className={styles.input}
                  max={99}
                  min={0}
                  onChange={(event) => setCreateRank(event.target.value)}
                  type="number"
                  value={createRank}
                />
              </label>
              <label className={styles.checkboxRow}>
                <input
                  checked={createDefault}
                  onChange={(event) => setCreateDefault(event.target.checked)}
                  type="checkbox"
                />
                <span>{labels.fields.isDefault}</span>
              </label>
            </>
          ) : activeTab === "projects" ? (
            <>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{labels.fields.status}</span>
                <select
                  className={styles.select}
                  onChange={(event) =>
                    setCreateProjectStatus(event.target.value === "archived" ? "archived" : "active")
                  }
                  value={createProjectStatus}
                >
                  <option value="active">{labels.statuses.active}</option>
                  <option value="archived">{labels.statuses.archived}</option>
                </select>
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{labels.fields.sortOrder}</span>
                <input
                  className={styles.input}
                  onChange={(event) => setCreateOrder(event.target.value)}
                  type="number"
                  value={createOrder}
                />
              </label>
            </>
          ) : activeTab === "milestones" ? (
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{labels.fields.state}</span>
              <select
                className={styles.select}
                onChange={(event) =>
                  setCreateMilestoneState(event.target.value === "closed" ? "closed" : "open")
                }
                value={createMilestoneState}
              >
                <option value="open">{labels.statuses.open}</option>
                <option value="closed">{labels.statuses.closed}</option>
              </select>
            </label>
          ) : (
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{labels.fields.sortOrder}</span>
              <input
                className={styles.input}
                onChange={(event) => setCreateOrder(event.target.value)}
                type="number"
                value={createOrder}
              />
            </label>
          )}

          <div>
            <button
              className={styles.btnPrimary}
              data-mega-admin-issues="create-submit"
              disabled={busy || !createName.trim()}
              type="submit"
            >
              {createMutation.isPending ? labels.actions.creating : labels.actions.create}
            </button>
          </div>
        </form>
      </section>

      {catalogQuery.isPending ? (
        <p className={styles.cardDesc} role="status">
          {labels.loading}
        </p>
      ) : catalogQuery.isError ? (
        <div className={styles.card} role="alert">
          <p className={styles.alertError}>{labels.loadError}</p>
          <div>
            <button
              className={styles.btnGhost}
              onClick={() => void catalogQuery.refetch()}
              type="button"
            >
              {labels.retry}
            </button>
          </div>
        </div>
      ) : activeTab === "labels" ? (
        catalog!.labels.length === 0 ? (
          <p className={styles.empty}>{labels.empty.labels}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{labels.fields.name}</th>
                  <th>{labels.fields.description}</th>
                  <th>{labels.fields.sortOrder}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {catalog!.labels.map((item) =>
                  editingId === item.id ? (
                    <tr data-item-id={item.id} key={item.id}>
                      <td>
                        <div style={{ display: "grid", gap: 6 }}>
                          <input
                            aria-label={labels.fields.name}
                            className={styles.input}
                            onChange={(e) => setEditName(e.target.value)}
                            value={editName}
                          />
                          <SwatchPicker
                            label={labels.fields.color}
                            onChange={setEditColor}
                            value={editColor}
                          />
                        </div>
                      </td>
                      <td>
                        <input
                          aria-label={labels.fields.description}
                          className={styles.input}
                          onChange={(e) => setEditDescription(e.target.value)}
                          value={editDescription}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={labels.fields.sortOrder}
                          className={styles.input}
                          onChange={(e) => setEditOrder(e.target.value)}
                          style={{ width: 76 }}
                          type="number"
                          value={editOrder}
                        />
                      </td>
                      <td>
                        <div className={styles.rowActions}>
                          <button
                            className={styles.btnPrimary}
                            disabled={busy || !editName.trim()}
                            onClick={() =>
                              updateMutation.mutate({
                                tab: "labels",
                                id: item.id,
                                body: {
                                  name: editName.trim(),
                                  color: editColor,
                                  description: editDescription.trim(),
                                  sortOrder: Number.parseInt(editOrder, 10) || 0,
                                },
                              })
                            }
                            type="button"
                          >
                            {labels.actions.save}
                          </button>
                          <button
                            className={styles.btnGhost}
                            onClick={() => setEditingId(null)}
                            type="button"
                          >
                            {labels.actions.cancel}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr data-item-id={item.id} key={item.id}>
                      <td>
                        <span
                          className={styles.colorPill}
                          style={{
                            background: `color-mix(in srgb, ${item.color} 14%, transparent)`,
                            borderColor: `color-mix(in srgb, ${item.color} 35%, transparent)`,
                          }}
                        >
                          <span className={styles.colorDot} style={{ background: item.color }} />
                          {item.name}
                        </span>
                      </td>
                      <td>{item.description || "—"}</td>
                      <td className={styles.mono}>{item.sortOrder}</td>
                      <td>
                        <div className={styles.rowActions}>
                          <button
                            className={styles.btnGhost}
                            onClick={() => {
                              setEditingId(item.id);
                              setEditName(item.name);
                              setEditColor(item.color);
                              setEditDescription(item.description);
                              setEditOrder(String(item.sortOrder));
                            }}
                            type="button"
                          >
                            {labels.actions.edit}
                          </button>
                          <button
                            className={styles.btnDanger}
                            data-mega-admin-issues="delete"
                            disabled={busy}
                            onClick={() => deleteMutation.mutate({ tab: "labels", id: item.id })}
                            type="button"
                          >
                            {labels.actions.delete}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )
      ) : activeTab === "types" ? (
        catalog!.types.length === 0 ? (
          <p className={styles.empty}>{labels.empty.types}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{labels.fields.key}</th>
                  <th>{labels.fields.name}</th>
                  <th>{labels.fields.description}</th>
                  <th>{labels.fields.sortOrder}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {catalog!.types.map((item) =>
                  editingId === item.id ? (
                    <tr data-item-id={item.id} key={item.id}>
                      <td>
                        <input
                          aria-label={labels.fields.key}
                          className={styles.input}
                          onChange={(e) => setEditKey(e.target.value)}
                          value={editKey}
                        />
                      </td>
                      <td>
                        <div style={{ display: "grid", gap: 6 }}>
                          <input
                            aria-label={labels.fields.name}
                            className={styles.input}
                            onChange={(e) => setEditName(e.target.value)}
                            value={editName}
                          />
                          <SwatchPicker
                            label={labels.fields.color}
                            onChange={setEditColor}
                            value={editColor}
                          />
                        </div>
                      </td>
                      <td>
                        <input
                          aria-label={labels.fields.description}
                          className={styles.input}
                          onChange={(e) => setEditDescription(e.target.value)}
                          value={editDescription}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={labels.fields.sortOrder}
                          className={styles.input}
                          onChange={(e) => setEditOrder(e.target.value)}
                          style={{ width: 76 }}
                          type="number"
                          value={editOrder}
                        />
                      </td>
                      <td>
                        <div className={styles.rowActions}>
                          <button
                            className={styles.btnPrimary}
                            disabled={busy || !editKey.trim() || !editName.trim()}
                            onClick={() =>
                              updateMutation.mutate({
                                tab: "types",
                                id: item.id,
                                body: {
                                  key: editKey.trim(),
                                  name: editName.trim(),
                                  color: editColor,
                                  description: editDescription.trim(),
                                  sortOrder: Number.parseInt(editOrder, 10) || 0,
                                },
                              })
                            }
                            type="button"
                          >
                            {labels.actions.save}
                          </button>
                          <button
                            className={styles.btnGhost}
                            onClick={() => setEditingId(null)}
                            type="button"
                          >
                            {labels.actions.cancel}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr data-item-id={item.id} key={item.id}>
                      <td className={styles.mono}>{item.key}</td>
                      <td>
                        <span className={styles.colorPill}>
                          <span className={styles.colorDot} style={{ background: item.color }} />
                          {item.name}
                        </span>
                      </td>
                      <td>{item.description || "—"}</td>
                      <td className={styles.mono}>{item.sortOrder}</td>
                      <td>
                        <div className={styles.rowActions}>
                          <button
                            className={styles.btnGhost}
                            onClick={() => {
                              setEditingId(item.id);
                              setEditKey(item.key);
                              setEditName(item.name);
                              setEditColor(item.color);
                              setEditDescription(item.description);
                              setEditOrder(String(item.sortOrder));
                            }}
                            type="button"
                          >
                            {labels.actions.edit}
                          </button>
                          <button
                            className={styles.btnDanger}
                            data-mega-admin-issues="delete"
                            disabled={busy}
                            onClick={() => deleteMutation.mutate({ tab: "types", id: item.id })}
                            type="button"
                          >
                            {labels.actions.delete}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )
      ) : activeTab === "priorities" ? (
        catalog!.priorities.length === 0 ? (
          <p className={styles.empty}>{labels.empty.priorities}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{labels.fields.key}</th>
                  <th>{labels.fields.name}</th>
                  <th>{labels.fields.rank}</th>
                  <th>{labels.fields.isDefault}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {catalog!.priorities.map((item) =>
                  editingId === item.id ? (
                    <tr data-item-id={item.id} key={item.id}>
                      <td>
                        <input
                          aria-label={labels.fields.key}
                          className={styles.input}
                          onChange={(e) => setEditKey(e.target.value)}
                          value={editKey}
                        />
                      </td>
                      <td>
                        <div style={{ display: "grid", gap: 6 }}>
                          <input
                            aria-label={labels.fields.name}
                            className={styles.input}
                            onChange={(e) => setEditName(e.target.value)}
                            value={editName}
                          />
                          <SwatchPicker
                            label={labels.fields.color}
                            onChange={setEditColor}
                            value={editColor}
                          />
                        </div>
                      </td>
                      <td>
                        <input
                          aria-label={labels.fields.rank}
                          className={styles.input}
                          max={99}
                          min={0}
                          onChange={(e) => setEditRank(e.target.value)}
                          style={{ width: 76 }}
                          type="number"
                          value={editRank}
                        />
                      </td>
                      <td>
                        <input
                          checked={editDefault}
                          onChange={(e) => setEditDefault(e.target.checked)}
                          type="checkbox"
                        />
                      </td>
                      <td>
                        <div className={styles.rowActions}>
                          <button
                            className={styles.btnPrimary}
                            disabled={busy || !editKey.trim() || !editName.trim()}
                            onClick={() =>
                              updateMutation.mutate({
                                tab: "priorities",
                                id: item.id,
                                body: {
                                  key: editKey.trim(),
                                  name: editName.trim(),
                                  color: editColor,
                                  description: editDescription.trim(),
                                  rank: Number.parseInt(editRank, 10) || 0,
                                  isDefault: editDefault,
                                },
                              })
                            }
                            type="button"
                          >
                            {labels.actions.save}
                          </button>
                          <button
                            className={styles.btnGhost}
                            onClick={() => setEditingId(null)}
                            type="button"
                          >
                            {labels.actions.cancel}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr data-item-id={item.id} key={item.id}>
                      <td className={styles.mono}>{item.key}</td>
                      <td>
                        <span className={styles.colorPill}>
                          <span className={styles.colorDot} style={{ background: item.color }} />
                          {item.name}
                        </span>
                      </td>
                      <td className={styles.mono}>{item.rank}</td>
                      <td>
                        {item.isDefault ? (
                          <span className={`${styles.badge} ${styles.badgeAccent}`}>
                            {labels.fields.isDefault}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <div className={styles.rowActions}>
                          <button
                            className={styles.btnGhost}
                            onClick={() => {
                              setEditingId(item.id);
                              setEditKey(item.key);
                              setEditName(item.name);
                              setEditColor(item.color);
                              setEditDescription(item.description);
                              setEditRank(String(item.rank));
                              setEditDefault(item.isDefault);
                            }}
                            type="button"
                          >
                            {labels.actions.edit}
                          </button>
                          <button
                            className={styles.btnDanger}
                            data-mega-admin-issues="delete"
                            disabled={busy}
                            onClick={() => deleteMutation.mutate({ tab: "priorities", id: item.id })}
                            type="button"
                          >
                            {labels.actions.delete}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )
      ) : activeTab === "projects" ? (
        catalog!.projects.length === 0 ? (
          <p className={styles.empty}>{labels.empty.projects}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{labels.fields.name}</th>
                  <th>{labels.fields.description}</th>
                  <th>{labels.fields.status}</th>
                  <th>{labels.fields.sortOrder}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {catalog!.projects.map((item) =>
                  editingId === item.id ? (
                    <tr data-item-id={item.id} key={item.id}>
                      <td>
                        <div style={{ display: "grid", gap: 6 }}>
                          <input
                            aria-label={labels.fields.name}
                            className={styles.input}
                            onChange={(e) => setEditName(e.target.value)}
                            value={editName}
                          />
                          <SwatchPicker
                            label={labels.fields.color}
                            onChange={setEditColor}
                            value={editColor}
                          />
                        </div>
                      </td>
                      <td>
                        <input
                          aria-label={labels.fields.description}
                          className={styles.input}
                          onChange={(e) => setEditDescription(e.target.value)}
                          value={editDescription}
                        />
                      </td>
                      <td>
                        <select
                          aria-label={labels.fields.status}
                          className={styles.select}
                          onChange={(e) =>
                            setEditProjectStatus(e.target.value === "archived" ? "archived" : "active")
                          }
                          value={editProjectStatus}
                        >
                          <option value="active">{labels.statuses.active}</option>
                          <option value="archived">{labels.statuses.archived}</option>
                        </select>
                      </td>
                      <td>
                        <input
                          aria-label={labels.fields.sortOrder}
                          className={styles.input}
                          onChange={(e) => setEditOrder(e.target.value)}
                          style={{ width: 76 }}
                          type="number"
                          value={editOrder}
                        />
                      </td>
                      <td>
                        <div className={styles.rowActions}>
                          <button
                            className={styles.btnPrimary}
                            disabled={busy || !editName.trim()}
                            onClick={() =>
                              updateMutation.mutate({
                                tab: "projects",
                                id: item.id,
                                body: {
                                  name: editName.trim(),
                                  color: editColor,
                                  description: editDescription.trim(),
                                  status: editProjectStatus,
                                  sortOrder: Number.parseInt(editOrder, 10) || 0,
                                },
                              })
                            }
                            type="button"
                          >
                            {labels.actions.save}
                          </button>
                          <button
                            className={styles.btnGhost}
                            onClick={() => setEditingId(null)}
                            type="button"
                          >
                            {labels.actions.cancel}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr data-item-id={item.id} key={item.id}>
                      <td>
                        <span className={styles.colorPill}>
                          <span className={styles.colorDot} style={{ background: item.color }} />
                          {item.name}
                        </span>
                      </td>
                      <td>{item.description || "—"}</td>
                      <td>
                        <span className={styles.badge}>
                          {item.status === "archived" ? labels.statuses.archived : labels.statuses.active}
                        </span>
                      </td>
                      <td className={styles.mono}>{item.sortOrder}</td>
                      <td>
                        <div className={styles.rowActions}>
                          <button
                            className={styles.btnGhost}
                            onClick={() => {
                              setEditingId(item.id);
                              setEditName(item.name);
                              setEditColor(item.color);
                              setEditDescription(item.description);
                              setEditProjectStatus(item.status);
                              setEditOrder(String(item.sortOrder));
                            }}
                            type="button"
                          >
                            {labels.actions.edit}
                          </button>
                          <button
                            className={styles.btnDanger}
                            data-mega-admin-issues="delete"
                            disabled={busy}
                            onClick={() => deleteMutation.mutate({ tab: "projects", id: item.id })}
                            type="button"
                          >
                            {labels.actions.delete}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )
      ) : catalog!.milestones.length === 0 ? (
        <p className={styles.empty}>{labels.empty.milestones}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{labels.fields.title}</th>
                <th>{labels.fields.description}</th>
                <th>{labels.fields.dueDate}</th>
                <th>{labels.fields.state}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {catalog!.milestones.map((item) =>
                editingId === item.id ? (
                  <tr data-item-id={item.id} key={item.id}>
                    <td>
                      <input
                        aria-label={labels.fields.title}
                        className={styles.input}
                        onChange={(e) => setEditName(e.target.value)}
                        value={editName}
                      />
                    </td>
                    <td>
                      <input
                        aria-label={labels.fields.description}
                        className={styles.input}
                        onChange={(e) => setEditDescription(e.target.value)}
                        value={editDescription}
                      />
                    </td>
                    <td>
                      <input
                        aria-label={labels.fields.dueDate}
                        className={styles.input}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        type="date"
                        value={editDueDate}
                      />
                    </td>
                    <td>
                      <select
                        aria-label={labels.fields.state}
                        className={styles.select}
                        onChange={(e) =>
                          setEditMilestoneState(e.target.value === "closed" ? "closed" : "open")
                        }
                        value={editMilestoneState}
                      >
                        <option value="open">{labels.statuses.open}</option>
                        <option value="closed">{labels.statuses.closed}</option>
                      </select>
                    </td>
                    <td>
                      <div className={styles.rowActions}>
                        <button
                          className={styles.btnPrimary}
                          disabled={busy || !editName.trim()}
                          onClick={() =>
                            updateMutation.mutate({
                              tab: "milestones",
                              id: item.id,
                              body: {
                                title: editName.trim(),
                                description: editDescription.trim(),
                                dueDate: editDueDate.trim() ? editDueDate.trim() : null,
                                state: editMilestoneState,
                              },
                            })
                          }
                          type="button"
                        >
                          {labels.actions.save}
                        </button>
                        <button
                          className={styles.btnGhost}
                          onClick={() => setEditingId(null)}
                          type="button"
                        >
                          {labels.actions.cancel}
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr data-item-id={item.id} key={item.id}>
                    <td>
                      <div style={{ display: "grid", gap: 3 }}>
                        <strong>{item.title}</strong>
                        <span className={styles.mono} style={{ color: "var(--mega-muted)" }}>
                          {labels.milestoneProgress
                            .replace("{closed}", String(item.closedIssueCount))
                            .replace("{open}", String(item.openIssueCount))
                            .replace("{percent}", String(item.progress))}
                        </span>
                      </div>
                    </td>
                    <td>{item.description || "—"}</td>
                    <td className={styles.mono}>{item.dueDate || "—"}</td>
                    <td>
                      <span
                        className={`${styles.badge} ${item.state === "open" ? styles.badgeAccent : ""}`}
                      >
                        {item.state === "closed" ? labels.statuses.closed : labels.statuses.open}
                      </span>
                    </td>
                    <td>
                      <div className={styles.rowActions}>
                        <button
                          className={styles.btnGhost}
                          onClick={() => {
                            setEditingId(item.id);
                            setEditName(item.title);
                            setEditDescription(item.description);
                            setEditDueDate(item.dueDate ?? "");
                            setEditMilestoneState(item.state);
                          }}
                          type="button"
                        >
                          {labels.actions.edit}
                        </button>
                        <button
                          className={styles.btnDanger}
                          data-mega-admin-issues="delete"
                          disabled={busy}
                          onClick={() => deleteMutation.mutate({ tab: "milestones", id: item.id })}
                          type="button"
                        >
                          {labels.actions.delete}
                        </button>
                      </div>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
