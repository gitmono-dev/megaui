import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "apps/web/tests/e2e",
  testMatch: ["system-admin-entry.spec.ts", "system-admin-users.spec.ts", "system-admin-audit.spec.ts", "system-admin-code-readme.spec.ts", "system-admin-code-admins.spec.ts", "system-admin-groups.spec.ts", "system-admin-group-create.spec.ts", "system-admin-group-update.spec.ts", "system-admin-group-delete.spec.ts", "system-admin-group-members.spec.ts", "system-admin-group-member-remove.spec.ts", "system-admin-notifications.spec.ts", "system-admin-notification-update.spec.ts", "system-admin-push-queue.spec.ts", "system-admin-push-queue-run.spec.ts", "system-admin-push-queue-hard-stop.spec.ts", "system-admin-push-queue-cancel.spec.ts", "system-admin-orion-get.spec.ts", "system-admin-orion-logs.spec.ts", "system-admin-orion-create.spec.ts", "system-admin-orion-retry.spec.ts"],
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  timeout: 60_000,
  use: { baseURL: "http://127.0.0.1:3310" },
  webServer: {
    command: "pnpm exec tsx --tsconfig apps/web/tsconfig.json apps/web/tests/e2e/system-admin-entry-server.ts",
    url: "http://127.0.0.1:3310/health",
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
    },
  },
});
