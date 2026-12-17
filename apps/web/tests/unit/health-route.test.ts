import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, HEAD } from "@/app/api/health/route";
import { env } from "@/lib/env";

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("@megaui/database", () => ({ getDb: () => ({ execute }) }));

describe("Web readiness", () => {
  beforeEach(() => { execute.mockReset(); });

  it.each([
    { method: "GET", handler: GET },
    { method: "HEAD", handler: HEAD },
  ])("checks PostgreSQL on every $method and reports failures without details", async ({ method, handler }) => {
    const detail = "private database connection error";
    execute.mockResolvedValueOnce({ rows: [{ value: 1 }] }).mockRejectedValueOnce(new Error(detail));

    for (const [code, status] of [[200, "healthy"], [503, "unhealthy"]] as const) {
      const response = await handler();
      expect(response.status).toBe(code);
      expect(response.headers.get("Cache-Control")).toBe("no-cache, no-store, must-revalidate");
      expect(response.headers.get("Pragma")).toBe("no-cache");
      expect(response.headers.get("Expires")).toBe("0");
      if (method === "HEAD") {
        expect(response.body).toBeNull();
      } else {
        const body = await response.text();
        expect(body).not.toContain(detail);
        expect(JSON.parse(body)).toEqual({
          status,
          timestamp: expect.any(String),
          application: env.MEGAUI_APP_NAME,
          checks: { database: { status, responseTimeMs: expect.any(Number) } },
          responseTimeMs: expect.any(Number),
        });
      }
    }

    expect(execute).toHaveBeenCalledTimes(2);
    const dialect = new PgDialect();
    for (const [query] of execute.mock.calls) {
      expect(dialect.sqlToQuery(query)).toMatchObject({ sql: "SELECT 1", params: [] });
    }
  });
});
