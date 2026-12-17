import { internalEmailIdempotency, userPresence } from "@megaui/database";
import { getTableColumns, getTableName } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { systemAdminAudit, systemAdminOperation } from "./system-admin-audit";
import {
  megaAgentThreads,
  megaBotGrantResources,
  megaBotGrants,
  megaBots,
  megaBotTokens,
  megaChannels,
  megaChannelMembers,
  megaClComments,
  megaClLinks,
  megaClPublicIds,
  megaCls,
  megaContent,
  megaContentBlocks,
  megaContentLinks,
  megaDocCollaborators,
  megaDocComments,
  megaDocs,
  megaDocStars,
  megaDocVersions,
  megaInlineComments,
  megaIssueComments,
  megaIssueLabels,
  megaIssueMilestones,
  megaIssuePriorityCatalog,
  megaIssueProjects,
  megaIssueTypes,
  megaIssues,
  megaMessages,
  megaNotifications,
  megaReleases,
  megaSiteSettings,
} from "./index";

const EXPECTED_TABLES = [
  megaDocs,
  megaDocVersions,
  megaDocStars,
  megaDocCollaborators,
  megaDocComments,
  megaContent,
  megaContentLinks,
  megaContentBlocks,
  megaIssues,
  megaIssueComments,
  megaIssueLabels,
  megaIssueTypes,
  megaIssuePriorityCatalog,
  megaIssueProjects,
  megaIssueMilestones,
  megaCls,
  megaClLinks,
  megaClPublicIds,
  megaClComments,
  megaInlineComments,
  megaReleases,
  megaChannels,
  megaMessages,
  megaAgentThreads,
  megaChannelMembers,
  megaNotifications,
  megaSiteSettings,
  megaBots,
  megaBotTokens,
  megaBotGrants,
  megaBotGrantResources,
] as const;

describe("mega schema table inventory (PK-05 AC1 / BOT-01)", () => {
  it("exports exactly the 31 mega tables (no SaaS tables)", () => {
    const names = EXPECTED_TABLES.map((table) => getTableName(table)).sort();
    expect(names).toEqual(
      [
        "mega_docs",
        "mega_doc_versions",
        "mega_doc_stars",
        "mega_doc_collaborators",
        "mega_doc_comments",
        "mega_content",
        "mega_content_links",
        "mega_content_blocks",
        "mega_issues",
        "mega_issue_comments",
        "mega_issue_labels",
        "mega_issue_types",
        "mega_issue_priorities",
        "mega_issue_projects",
        "mega_issue_milestones",
        "mega_cls",
        "mega_cl_links",
        "mega_cl_public_ids",
        "mega_cl_comments",
        "mega_inline_comments",
        "mega_releases",
        "mega_channels",
        "mega_messages",
        "mega_agent_threads",
        "mega_channel_members",
        "mega_notifications",
        "mega_site_settings",
        "mega_bots",
        "mega_bot_tokens",
        "mega_bot_grants",
        "mega_bot_grant_resources",
      ].sort(),
    );
    expect(names).toHaveLength(31);
  });

  it("keeps user-owned FK columns that cascade on user delete (sample)", () => {
    const docs = getTableColumns(megaDocs);
    expect(docs.authorId.notNull).toBe(true);
    const issues = getTableColumns(megaIssues);
    expect(issues.authorId.notNull).toBe(true);
    const members = getTableColumns(megaChannelMembers);
    expect(members.userId.notNull).toBe(true);
  });
});

describe("ADM-17 system admin audit tables", () => {
  it("keeps recovery_json off the audit table and on the operation table", () => {
    expect(Object.keys(getTableColumns(systemAdminAudit)).sort()).toEqual([
      "action", "actorKind", "actorUserId", "createdAt", "id", "reasonCode", "requestId", "result", "targetRef", "targetUserId",
    ]);
    expect(getTableName(systemAdminAudit)).toBe("system_admin_audit");
    expect(Object.keys(getTableColumns(systemAdminOperation)).sort()).toEqual([
      "action", "actorUserId", "createdAt", "id", "recoveryJson", "requestFingerprint", "resultJson", "state", "targetRef", "updatedAt",
    ]);
  });
});

describe("BOT-01: bot tables, doc epoch/revision columns, and FK delete rules", () => {
  function fkSummary(table: Parameters<typeof getTableConfig>[0]) {
    return getTableConfig(table)
      .foreignKeys.map((fk) => {
        const ref = fk.reference();
        return {
          columns: ref.columns.map((c) => c.name),
          foreignTable: getTableName(ref.foreignTable),
          foreignColumns: ref.foreignColumns.map((c) => c.name),
          onDelete: fk.onDelete ?? "no action",
        };
      })
      .sort((a, b) => a.columns.join(",").localeCompare(b.columns.join(",")));
  }

  it("declares hash-only secret columns on bot tokens and grants", () => {
    const tokenCols = getTableColumns(megaBotTokens);
    expect(tokenCols.tokenHash.getSQLType()).toBe("varchar(64)");
    expect(tokenCols.tokenHash.notNull).toBe(true);
    expect(Object.keys(tokenCols)).not.toContain("token");
    expect(Object.keys(tokenCols)).not.toContain("plaintext");

    const grantCols = getTableColumns(megaBotGrants);
    expect(grantCols.grantHash.getSQLType()).toBe("varchar(64)");
    expect(grantCols.grantHash.notNull).toBe(true);
    expect(Object.keys(grantCols)).not.toContain("grant");
    expect(Object.keys(grantCols)).not.toContain("plaintext");
  });

  it("adds nullable actor_bot_id and default-1 bot_write_epoch/body_revision columns", () => {
    const docs = getTableColumns(megaDocs);
    expect(docs.actorBotId.name).toBe("actor_bot_id");
    expect(docs.actorBotId.notNull).toBe(false);
    expect(docs.botWriteEpoch.name).toBe("bot_write_epoch");
    expect(docs.botWriteEpoch.notNull).toBe(true);
    expect(docs.botWriteEpoch.hasDefault).toBe(true);
    expect(docs.botWriteEpoch.default).toBe(1);
    expect(docs.bodyRevision.name).toBe("body_revision");
    expect(docs.bodyRevision.notNull).toBe(true);
    expect(docs.bodyRevision.hasDefault).toBe(true);
    expect(docs.bodyRevision.default).toBe(1);

    const docVersions = getTableColumns(megaDocVersions);
    expect(docVersions.actorBotId.name).toBe("actor_bot_id");
    expect(docVersions.actorBotId.notNull).toBe(false);

    const messages = getTableColumns(megaMessages);
    expect(messages.actorBotId.name).toBe("actor_bot_id");
    expect(messages.actorBotId.notNull).toBe(false);
  });

  it("enforces ADR-BOT-01 FK delete policies including user ON DELETE RESTRICT", () => {
    expect(fkSummary(megaBots)).toEqual([
      { columns: ["created_by"], foreignTable: "user", foreignColumns: ["id"], onDelete: "restrict" },
    ]);
    expect(fkSummary(megaBotTokens)).toEqual([
      { columns: ["bot_id"], foreignTable: "mega_bots", foreignColumns: ["id"], onDelete: "restrict" },
      { columns: ["created_by"], foreignTable: "user", foreignColumns: ["id"], onDelete: "restrict" },
    ]);
    expect(fkSummary(megaBotGrants)).toEqual([
      { columns: ["bot_id"], foreignTable: "mega_bots", foreignColumns: ["id"], onDelete: "restrict" },
      { columns: ["user_id"], foreignTable: "user", foreignColumns: ["id"], onDelete: "restrict" },
    ]);
    expect(fkSummary(megaBotGrantResources)).toEqual([
      { columns: ["grant_id"], foreignTable: "mega_bot_grants", foreignColumns: ["id"], onDelete: "cascade" },
    ]);
    expect(fkSummary(megaDocs)).toContainEqual({
      columns: ["actor_bot_id"],
      foreignTable: "mega_bots",
      foreignColumns: ["id"],
      onDelete: "set null",
    });
    expect(fkSummary(megaDocVersions)).toContainEqual({
      columns: ["actor_bot_id"],
      foreignTable: "mega_bots",
      foreignColumns: ["id"],
      onDelete: "set null",
    });
    expect(fkSummary(megaMessages)).toContainEqual({
      columns: ["actor_bot_id"],
      foreignTable: "mega_bots",
      foreignColumns: ["id"],
      onDelete: "set null",
    });
  });
});

it("KUI-21: exposes presence per user with a timestamp index and a cascading user reference", () => {
  expect(getTableName(userPresence)).toBe("user_presence");
  const config = getTableConfig(userPresence);
  expect(config.columns.filter(column => column.primary).map(column => column.name)).toEqual(["user_id"]);
  expect(userPresence.userId.notNull).toBe(true);
  expect(userPresence.lastSeenAt.notNull).toBe(true);
  expect(userPresence.lastSeenAt.getSQLType()).toBe("timestamp with time zone");
  expect(config.foreignKeys).toHaveLength(1);
  const fk = config.foreignKeys[0]!;
  const ref = fk.reference();
  expect(ref.columns.map(column => column.name)).toEqual(["user_id"]);
  expect(getTableName(ref.foreignTable)).toBe("user");
  expect(ref.foreignColumns.map(column => column.name)).toEqual(["id"]);
  expect(fk.onDelete).toBe("cascade");
  expect(config.indexes.map(index => index.config)).toMatchObject([{
    name: "user_presence_last_seen_at_idx", method: "btree", columns: [{ name: "last_seen_at" }],
  }]);
});

it("KUI-22: exports the email idempotency key and required state", () => {
  expect(getTableName(internalEmailIdempotency)).toBe("internal_email_idempotency");
  const { idempotencyKey, state } = getTableColumns(internalEmailIdempotency);
  expect(idempotencyKey).toMatchObject({ name: "idempotency_key", primary: true, notNull: true });
  expect(state).toMatchObject({ name: "state", primary: false, notNull: true });
  expect(idempotencyKey.getSQLType()).toBe("text");
  expect(state.getSQLType()).toBe("text");
});

it("KUI-31: requires fingerprint, provider and attempt count for email claims", () => {
  const { requestFingerprint, provider, attemptCount } = getTableColumns(internalEmailIdempotency);
  expect([requestFingerprint, provider, attemptCount].map(column =>
    [column.name, column.getSQLType(), column.notNull, column.hasDefault],
  )).toEqual([
    ["request_fingerprint", "text", true, false],
    ["provider", "text", true, false],
    ["attempt_count", "integer", true, false],
  ]);
});

it("KUI-26: exports a nullable email lease and a required database timestamp", () => {
  const { ownerId, leaseExpiresAt, createdAt } = getTableColumns(internalEmailIdempotency);
  expect([ownerId, leaseExpiresAt, createdAt].map(column =>
    [column.name, column.getSQLType(), column.notNull, column.hasDefault],
  )).toEqual([
    ["owner_id", "text", false, false],
    ["lease_expires_at", "timestamp with time zone", false, false],
    ["created_at", "timestamp with time zone", true, true],
  ]);
});

it("KUI-24: exports optional submission and expiry times with a partial sweep index", () => {
  const { firstSubmittedAt, expiresAt } = getTableColumns(internalEmailIdempotency);
  expect([firstSubmittedAt, expiresAt].map(column =>
    [column.name, column.getSQLType(), column.notNull, column.hasDefault],
  )).toEqual([
    ["first_submitted_at", "timestamp with time zone", false, false],
    ["expires_at", "timestamp with time zone", false, false],
  ]);
  expect(getTableConfig(internalEmailIdempotency).indexes.map(index => index.config)).toMatchObject([{
    name: "internal_email_idempotency_sweep_idx", method: "btree", columns: [{ name: "expires_at" }], where: expect.anything(),
  }]);
});
