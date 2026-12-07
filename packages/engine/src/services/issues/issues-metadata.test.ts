import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabaseClient } from "@megaui/database";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { seedMegaDatabase } from "../../seed";
import { USERS } from "../../testing/fixtures";
import { createIssueMetadataService, createIssuesService } from "./index";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(dirname, "../../../../database/drizzle");
const adminDatabaseUrl = process.env.DATABASE_URL;

if (!adminDatabaseUrl) {
  if (process.env.CI === "true") {
    throw new Error("[@megaui/engine] issues-metadata.test.ts: DATABASE_URL is required in CI.");
  }
  console.warn("[@megaui/engine] issues-metadata.test.ts: DATABASE_URL is unset — skipping PG metadata suite.");
}

function oneShotDatabaseUrl(baseUrl: string, dbName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

describe.skipIf(!adminDatabaseUrl)("Issue metadata catalog CRUD & updateIssue (PG)", () => {
  const testDbName = `megaui_issuemeta_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  let connectionString = "";

  beforeAll(async () => {
    const adminClient = createDatabaseClient({ connectionString: adminDatabaseUrl! });
    await adminClient.pool.query(`CREATE DATABASE "${testDbName}"`);
    await adminClient.close();

    connectionString = oneShotDatabaseUrl(adminDatabaseUrl!, testDbName);
    const dbClient = createDatabaseClient({ connectionString });
    await migrate(dbClient.db, { migrationsFolder });
    await seedMegaDatabase(dbClient.db);
    await dbClient.close();
  }, 60_000);

  afterAll(async () => {
    if (!adminDatabaseUrl) return;
    const adminClient = createDatabaseClient({ connectionString: adminDatabaseUrl });
    await adminClient.pool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [testDbName],
    );
    await adminClient.pool.query(`DROP DATABASE IF EXISTS "${testDbName}"`);
    await adminClient.close();
  });

  it("reads migration seeds, performs CRUD on Labels/Types/Priorities/Projects/Milestones, and hydrates issues", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const metadata = createIssueMetadataService(client.db);
      const issues = createIssuesService(client.db);

      const initialCatalog = await metadata.listAll();
      expect(initialCatalog.types.map((t) => t.key)).toEqual(["task", "bug", "feature"]);
      expect(initialCatalog.priorities.find((p) => p.isDefault)?.key).toBe("P2");

      const lbl = await metadata.createLabel({
        name: "roam-ui",
        color: "#106ba3",
        description: "Roam styling",
      });
      const typ = await metadata.createType({
        key: "security",
        name: "Security",
        color: "#db3737",
        description: "Security vulnerability",
      });
      const pri = await metadata.createPriority({
        key: "urgent",
        name: "Urgent",
        color: "#d9822b",
        rank: 0,
        isDefault: true,
      });
      const prj = await metadata.createProject({
        name: "Mega 0.45",
        color: "#0f9960",
      });
      const ms = await metadata.createMilestone({
        title: "v0.45.7",
        dueDate: "2026-12-31",
      });

      const afterDefaultSwap = await metadata.listPriorities();
      expect(afterDefaultSwap.filter((p) => p.isDefault).map((p) => p.key)).toEqual(["urgent"]);

      const created = await issues.createIssue(
        {
          title: "Custom metadata issue",
          body: "Hello **Roam**",
          bodyJson: '{"root":{"type":"root"}}',
          labels: [lbl.name],
          issueType: typ.key,
          projects: [prj.name],
          milestoneTitle: ms.title,
        },
        USERS.tianjing.id,
      );

      expect(created.priority).toBe("urgent");
      expect(created.issueType).toBe("security");
      expect(created.labels[0]?.color).toBe("#106ba3");
      expect(created.milestone?.dueDate).toBe("2026-12-31");
      expect(created.bodyJson).toBe('{"root":{"type":"root"}}');

      const patched = await issues.updateIssue(
        created.number,
        { priority: pri.key, assigneeIds: [USERS.rafael.id] },
        USERS.rafael.id,
      );
      expect(patched.assignees.map((a) => a.id)).toEqual([USERS.rafael.id]);

      const options = await issues.listPropertyOptions(USERS.tianjing.id);
      expect(options.labelItems?.some((l) => l.name === "roam-ui")).toBe(true);
      expect(options.milestoneItems?.find((m) => m.title === "v0.45.7")?.openIssueCount).toBe(1);

      await metadata.deleteLabel(lbl.id);
      await metadata.deleteType(typ.id);
      await metadata.deletePriority(pri.id);
      await metadata.deleteProject(prj.id);
      await metadata.deleteMilestone(ms.id);
    } finally {
      await client.close();
    }
  });
});
