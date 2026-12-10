import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import { createAuth } from "@megaui/auth";
import { createDatabaseClient } from "@megaui/database";
import { createIsolatedPostgres } from "@megaui/database/test-support";
import { MegaUnauthorizedError } from "@megaui/engine";

delete process.env.MEGAUI_SYSTEM_ADMIN_EMAILS;

async function main(): Promise<void> {
const isolated = await createIsolatedPostgres();
await isolated.migrate();
process.env.DATABASE_URL = isolated.databaseUrl;
process.env.AUTH_MODE = "legacy";
process.env.NODE_ENV = "test";
process.env.BETTER_AUTH_SECRET = "adm20-e2e-secret-at-least-32-characters";
process.env.BETTER_AUTH_URL = "http://127.0.0.1:3310";
process.env.APP_BASE_URL = "http://127.0.0.1:3310";
process.env.BETTER_AUTH_TRUSTED_ORIGINS = "http://127.0.0.1:3310";
process.env.EMAIL_PROVIDER = "test";
process.env.EMAIL_DEFAULT_FROM = "noreply@example.com";
process.env.MEGAUI_APP_NAME = "megaui";
delete process.env.AUTH_PROVIDER;
delete process.env.MEGA2_PUBLIC_BASE_URL;

const database = createDatabaseClient({ connectionString: isolated.databaseUrl });
const auth = createAuth({
  appName: "megaui",
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  db: database.db,
  email: {
    sendVerificationEmail: async () => ({ success: true }),
    sendResetPasswordEmail: async () => ({ success: true }),
  } as never,
  nodeEnv: "test",
});

async function signUp(email: string): Promise<string> {
  const response = await auth.handler(new Request(`${process.env.BETTER_AUTH_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: process.env.BETTER_AUTH_URL },
    body: JSON.stringify({ email, password: "adm20-password-long-enough", name: email }),
  }));
  if (response.status !== 200) throw new Error(`sign-up failed: ${response.status}`);
  const cookie = response.headers.getSetCookie().find(entry => entry.startsWith("better-auth.session_token="));
  if (!cookie) throw new Error("sign-up issued no cookie");
  return cookie.split(";", 1)[0]!;
}

const userCookie = await signUp("user@example.com");
const adminCookie = await signUp("admin@example.com");
const admin = await database.pool.query<{ id: string }>(`select id from "user" where email = 'admin@example.com'`);
const adminId = admin.rows[0]!.id;
const adminSession = await database.pool.query<{ id: string }>(`select id from "session" where user_id = $1`, [adminId]);
await database.pool.query(`update "user" set role = 'system_admin' where id = $1`, [adminId]);
await database.pool.query(
  `insert into system_admin_session (session_id, user_id) values ($1, $2)`,
  [adminSession.rows[0]!.id, adminId],
);

let dataRequests = 0;
const { requireSystemAdmin } = await import("../../lib/system-admin/gate");

function send(response: ServerResponse, status: number, body: string, type = "text/html; charset=utf-8"): void {
  response.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  response.end(body);
}

const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1:3310");
  if (url.pathname === "/health") {
    send(response, 200, JSON.stringify({ userCookie, adminCookie, dataRequests }), "application/json");
    return;
  }
  if (url.pathname.includes("/api/mega/") && !url.pathname.endsWith("/system-admin/me")) {
    dataRequests += 1;
    send(response, 500, "data", "text/plain");
    return;
  }
  if (url.pathname.endsWith("/workspace/admin/push-queue")) {
    try {
      await requireSystemAdmin(new Headers({ cookie: request.headers.cookie ?? "" }));
      send(response, 200, "<main><h1>Push queue</h1><pre>{\"queued\":2,\"running\":1}</pre><pre>{\"rate\":10}</pre></main>");
    } catch (error) {
      const status = error instanceof MegaUnauthorizedError ? 401 : 403;
      send(response, status, "forbidden");
    }
    return;
  }
  if (url.pathname.endsWith("/workspace/admin/orion")) {
    try {
      await requireSystemAdmin(new Headers({ cookie: request.headers.cookie ?? "" }));
      send(response, 200, "<main><h1>Orion task</h1></main>");
    } catch (error) {
      const status = error instanceof MegaUnauthorizedError ? 401 : 403;
      send(response, status, "forbidden");
    }
    return;
  }
  if (url.pathname.endsWith("/workspace/admin/notifications")) {
    try {
      await requireSystemAdmin(new Headers({ cookie: request.headers.cookie ?? "" }));
      send(response, 200, "<main><h1>Notification event types</h1><table><tr><td>issue_assigned</td><td>issue</td><td>Issue assigned</td><td>required</td><td>default-on</td></tr></table></main>");
    } catch (error) {
      const status = error instanceof MegaUnauthorizedError ? 401 : 403;
      send(response, status, "forbidden");
    }
    return;
  }
  if (url.pathname.endsWith("/workspace/admin/groups")) {
    try {
      await requireSystemAdmin(new Headers({ cookie: request.headers.cookie ?? "" }));
      // The Cedar ACL page as rendered for an `enforce` snapshot (see `groups/cedar-acl-panel.tsx`).
      send(response, 200, "<main data-mega-admin=\"groups\"><h1>Access control</h1><div data-mega-admin=\"cedar-status\" data-enforcement=\"enforce\">Enforcement: <span data-mega-admin=\"cedar-enforcement\">Enforce</span> Revision: <code data-mega-admin=\"cedar-revision\">0123456789ab</code></div><div role=\"tablist\"><button role=\"tab\" aria-selected=\"true\">Cedar groups</button><button role=\"tab\" aria-selected=\"false\">Directory permissions</button></div><section data-cedar-group=\"admin\"><h3>admin</h3></section><section data-cedar-group=\"matainer\"><h3>Maintainers (matainer)</h3></section><table><tr data-cedar-repo=\"/\"><td>/</td></tr></table></main>");
    } catch (error) {
      const status = error instanceof MegaUnauthorizedError ? 401 : 403;
      send(response, status, "forbidden");
    }
    return;
  }
  if (url.pathname.endsWith("/workspace/admin/code-admins")) {
    try {
      await requireSystemAdmin(new Headers({ cookie: request.headers.cookie ?? "" }));
      // The code-admins table as rendered from `{ admins, adminEntries }` (see `code-admins/code-admins-panel.tsx`).
      send(response, 200, "<main data-mega-admin=\"code-admins\"><h1>Code admins</h1><table><tr data-principal=\"fs_admin\"><td>Admin Person</td><td>admin@example.com</td><td><code>fs_admin</code></td><td><button data-mega-admin=\"root-admin-remove\" disabled>Remove</button></td></tr></table><p>The last root admin cannot be removed.</p></main>");
    } catch (error) {
      const status = error instanceof MegaUnauthorizedError ? 401 : 403;
      send(response, status, "forbidden");
    }
    return;
  }
  if (url.pathname.endsWith("/workspace/admin/code-readme")) {
    try {
      await requireSystemAdmin(new Headers({ cookie: request.headers.cookie ?? "" }));
      send(response, 200, "<main><h1>Code README</h1><textarea aria-label=\"Editor\"></textarea></main>");
    } catch (error) {
      const status = error instanceof MegaUnauthorizedError ? 401 : 403;
      send(response, status, "forbidden");
    }
    return;
  }
  if (url.pathname.endsWith("/workspace/admin/audit")) {
    try {
      await requireSystemAdmin(new Headers({ cookie: request.headers.cookie ?? "" }));
      send(response, 200, "<main><h1>Audit</h1><table><tr data-result=\"success\"><td>success</td></tr><tr data-result=\"rejected\"><td>rejected</td></tr><tr data-result=\"upstream_failed\"><td>upstream_failed</td></tr><tr data-result=\"unknown\"><td>unknown</td></tr></table></main>");
    } catch (error) {
      const status = error instanceof MegaUnauthorizedError ? 401 : 403;
      send(response, status, "forbidden");
    }
    return;
  }
  if (url.pathname.endsWith("/workspace/admin/users")) {
    try {
      await requireSystemAdmin(new Headers({ cookie: request.headers.cookie ?? "" }));
      const users = await database.pool.query(`select id, role, banned from "user" order by id limit 100`);
      const rows = users.rows.map(user => `<tr data-user-id="${user.id}"><td>${user.id}</td><td>${user.role}</td></tr>`).join("");
      send(response, 200, `<main><h1>Users</h1><table>${rows}</table></main>`);
    } catch (error) {
      const status = error instanceof MegaUnauthorizedError ? 401 : 403;
      send(response, status, "forbidden");
    }
    return;
  }
  if (url.pathname.endsWith("/workspace/admin")) {
    try {
      await requireSystemAdmin(new Headers({ cookie: request.headers.cookie ?? "" }));
      send(response, 200, "<main><h1>System overview</h1></main>");
    } catch (error) {
      const status = error instanceof MegaUnauthorizedError ? 401 : 403;
      send(response, status, "forbidden");
    }
    return;
  }
  send(response, 404, "missing", "text/plain");
});

server.listen(3310, "127.0.0.1");
const shutdown = async () => {
  server.close();
  await database.close();
  await isolated.destroy();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
}

void main();
