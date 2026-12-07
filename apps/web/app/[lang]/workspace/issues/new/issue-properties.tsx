"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ISSUE_TYPES,
  MEGA_ISSUE_PRIORITIES,
  type IssuePropertiesInput,
  type IssuePropertyOptions,
} from "@megaui/core";
import { megaGet } from "@megaui/ui/query";
import { useTranslation } from "@/hooks/use-translation";
import { authClient } from "@/lib/auth-client";
import { PropertyPicker, type PropertyChoice } from "./property-picker";
import styles from "./issue-composer.module.css";

function toggle(values: string[], id: string) {
  return values.includes(id) ? values.filter((value) => value !== id) : [...values, id];
}

function namedChoices(selected: string[], options: string[] = []): PropertyChoice[] {
  return [...new Set([...selected, ...options])].map((name) => ({ id: name, name }));
}

export function IssueProperties({
  value,
  onChange,
  disabled,
  asAside = true,
}: {
  value: IssuePropertiesInput;
  onChange: (patch: Partial<IssuePropertiesInput>) => void;
  disabled: boolean;
  asAside?: boolean;
}) {
  const { t } = useTranslation();
  const text = t.workspace.issues.properties;
  const { data: session } = authClient.useSession();
  const options = useQuery({
    queryKey: ["issue-property-options"],
    queryFn: () => megaGet<IssuePropertyOptions>("issues/property-options"),
  });
  const [active, setActive] = useState<string | null>(null);
  const selected = value.assigneeIds ?? [];
  const selfId = session?.user.id;
  const members = options.data?.members ?? [];
  const labelItems = options.data?.labelItems ?? [];
  const typeItems = options.data?.typeItems ?? [];
  const priorityItems = options.data?.priorityItems ?? [];
  const projectItems = options.data?.projectItems ?? [];
  const milestoneItems = options.data?.milestoneItems ?? [];

  const change = (patch: Partial<IssuePropertiesInput>) => onChange(patch);
  const popup = (key: keyof typeof text.editors) => ({
    open: !disabled && active === key,
    heading: text.editors[key],
    onOpenChange: (open: boolean) =>
      setActive((current) => (open ? key : current === key ? null : current)),
  });

  const status = options.isPending ? (
    <p className={styles.pickerNote} role="status">
      {t.workspace.issues.loading}
    </p>
  ) : options.isError ? (
    <p className={styles.pickerNote} role="alert">
      {text.loadError}{" "}
      <button onClick={() => void options.refetch()} type="button">
        {text.retry}
      </button>
    </p>
  ) : null;

  const labelColorByName = new Map(labelItems.map((item) => [item.name, item.color]));
  const labelChoices: PropertyChoice[] = namedChoices(
    value.labels ?? [],
    options.data?.labels,
  ).map((choice) => {
    const item = labelItems.find((entry) => entry.name === choice.name);
    return {
      ...choice,
      color: item?.color,
      description: item?.description || undefined,
    };
  });

  const typeChoices: PropertyChoice[] =
    typeItems.length > 0
      ? typeItems.map((item) => ({
          id: item.key,
          name: item.name,
          description: item.description || undefined,
          color: item.color,
          marker: item.key,
        }))
      : ISSUE_TYPES.map((id) => ({
          id,
          name: text.types[id],
          description: text.typeDescriptions[id],
          marker: id,
        }));

  const priorityChoices: PropertyChoice[] =
    priorityItems.length > 0
      ? [
          { id: "", name: `${text.defaultPriority} (${priorityItems.find((p) => p.isDefault)?.key ?? "P2"})` },
          ...priorityItems.map((item) => ({
            id: item.key,
            name: item.name !== item.key ? `${item.key} · ${item.name}` : item.key,
            color: item.color,
            description: item.description || undefined,
          })),
        ]
      : [
          { id: "", name: `${text.defaultPriority} (P2)` },
          ...namedChoices([...MEGA_ISSUE_PRIORITIES]),
        ];

  const projectChoices: PropertyChoice[] = namedChoices(
    value.projects ?? [],
    options.data?.projects,
  ).map((choice) => {
    const item = projectItems.find((entry) => entry.name === choice.name);
    return {
      ...choice,
      color: item?.color,
      description: item?.description || undefined,
    };
  });

  const milestoneChoices: PropertyChoice[] = namedChoices(
    value.milestoneTitle ? [value.milestoneTitle] : [],
    options.data?.milestones,
  ).map((choice) => {
    const item = milestoneItems.find((entry) => entry.title === choice.name);
    return {
      ...choice,
      description: item?.dueDate
        ? `${text.duePrefix} ${item.dueDate}${item.description ? ` · ${item.description}` : ""}`
        : item?.description || undefined,
    };
  });

  const selectedPriorityItem = value.priority
    ? priorityItems.find((item) => item.key === value.priority)
    : undefined;
  const selectedTypeItem = value.issueType
    ? typeChoices.find((item) => item.id === value.issueType)
    : undefined;

  const fieldsTitle = text.fields;
  const chooseOptionLabel = text.chooseOption;

  const content = (
    <fieldset aria-label={text.title} disabled={disabled}>
      <PropertyPicker
        {...popup("assignees")}
        choices={members.map((member) => ({ id: member.id, name: member.displayName }))}
        onPick={(id) => change({ assigneeIds: toggle(selected, id) })}
        placeholder={text.findMember}
        selected={selected}
        shortcut={
          selfId &&
          !selected.includes(selfId) &&
          selected.length < 32 ? (
            <>
              {selected.length === 0 ? " - " : " "}
              <button
                className={styles.self}
                onClick={() => change({ assigneeIds: [...selected, selfId] })}
                type="button"
              >
                {text.assignSelf}
              </button>
            </>
          ) : null
        }
        status={status}
        summary={
          selected.length > 0
            ? selected
                .map(
                  (id) =>
                    members.find((member) => member.id === id)?.displayName ??
                    (id === selfId ? text.self : id),
                )
                .join(", ")
            : text.unassigned
        }
        title={text.assignees}
        multiple
      />

      <PropertyPicker
        {...popup("labels")}
        allowNew
        choices={labelChoices}
        onPick={(id) => change({ labels: toggle(value.labels ?? [], id) })}
        placeholder={text.filterLabels}
        selected={value.labels ?? []}
        status={status}
        summary={
          (value.labels ?? []).length > 0 ? (
            <span className={styles.pillList}>
              {(value.labels ?? []).map((name) => {
                const color = labelColorByName.get(name) ?? "#5c7080";
                return (
                  <span
                    className={styles.colorPill}
                    key={name}
                    style={{
                      background: `color-mix(in srgb, ${color} 14%, transparent)`,
                      borderColor: `color-mix(in srgb, ${color} 35%, transparent)`,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className={styles.colorDot}
                      style={{ background: color }}
                    />
                    {name}
                  </span>
                );
              })}
            </span>
          ) : (
            text.noLabels
          )
        }
        title={text.labels}
        multiple
      />

      <PropertyPicker
        {...popup("type")}
        choices={typeChoices}
        onPick={(id) =>
          change({
            issueType: id === value.issueType ? null : id,
          })
        }
        placeholder={text.filterTypes}
        selected={value.issueType ? [value.issueType] : []}
        summary={
          value.issueType ? (
            <span className={styles.colorPill}>
              {selectedTypeItem?.color ? (
                <span
                  aria-hidden="true"
                  className={styles.colorDot}
                  style={{ background: selectedTypeItem.color }}
                />
              ) : null}
              {selectedTypeItem?.name ??
                text.types[value.issueType as keyof typeof text.types] ??
                value.issueType}
            </span>
          ) : (
            text.noType
          )
        }
        title={text.type}
      />

      <PropertyPicker
        {...popup("fields")}
        choices={priorityChoices}
        onPick={(id) =>
          change({
            priority: id ? id : undefined,
          })
        }
        placeholder={text.filterPriorities}
        selected={[value.priority ?? ""]}
        summary={
          <div className={styles.fieldRowCard}>
            <span className={styles.fieldSubLabel}>{text.priority}</span>
            <button
              className={styles.fieldTriggerInline}
              onClick={() => setActive((cur) => (cur === "fields" ? null : "fields"))}
              type="button"
            >
              {selectedPriorityItem?.color ? (
                <span
                  aria-hidden="true"
                  className={styles.colorDot}
                  style={{ background: selectedPriorityItem.color }}
                />
              ) : null}
              <span>
                {value.priority
                  ? selectedPriorityItem?.name && selectedPriorityItem.name !== value.priority
                    ? `${value.priority} · ${selectedPriorityItem.name}`
                    : value.priority
                  : chooseOptionLabel}
              </span>
            </button>
          </div>
        }
        title={fieldsTitle}
      />

      <PropertyPicker
        {...popup("projects")}
        allowNew
        choices={projectChoices}
        onPick={(id) => change({ projects: toggle(value.projects ?? [], id) })}
        placeholder={text.filterProjects}
        selected={value.projects ?? []}
        status={status}
        summary={
          (value.projects ?? []).length > 0 ? (
            <span className={styles.pillList}>
              {(value.projects ?? []).map((name) => {
                const color =
                  projectItems.find((item) => item.name === name)?.color ?? "#106ba3";
                return (
                  <span className={styles.colorPill} key={name}>
                    <span
                      aria-hidden="true"
                      className={styles.colorDot}
                      style={{ background: color }}
                    />
                    {name}
                  </span>
                );
              })}
            </span>
          ) : (
            text.noProjects
          )
        }
        title={text.projects}
        multiple
      />

      <PropertyPicker
        {...popup("milestone")}
        allowNew
        choices={milestoneChoices}
        onPick={(id) =>
          change({
            milestoneTitle: id === value.milestoneTitle ? null : id,
          })
        }
        placeholder={text.enterMilestone}
        selected={value.milestoneTitle ? [value.milestoneTitle] : []}
        status={status}
        summary={value.milestoneTitle || text.noMilestone}
        title={text.milestone}
      />
    </fieldset>
  );

  if (!asAside) return content;
  return (
    <aside aria-label={text.title} className={styles.sidebar}>
      {content}
    </aside>
  );
}
