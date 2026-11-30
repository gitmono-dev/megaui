// megaui-only: workspace-wide settings (admin settings page).
//
// The service stores and reads values only. Whether the caller may write is
// decided by the BFF (mega2 admin group) before `setCodeReadme` is called;
// the service still requires a signed-in actor so every write is attributed.
import { MEGA_CODE_README_MAX_LENGTH } from "@megaui/core";
import { getPool, megaSiteSettingKeys, megaSiteSettings, type Database } from "@megaui/database";
import { eq } from "drizzle-orm";

import { MegaBadRequestError, MegaUnauthorizedError } from "../../errors";

/** Upper bound on the stored Code root README, in UTF-16 code units. */
export const CODE_README_MAX_LENGTH = MEGA_CODE_README_MAX_LENGTH;

export interface CodeReadmeSetting {
  /** Markdown source; empty when no README is configured. */
  markdown: string;
  /** ISO timestamp of the last write, or `null` when never set. */
  updatedAt: string | null;
  /** User id of the last writer, or `null` when unknown. */
  updatedBy: string | null;
}

export interface SetCodeReadmeInput {
  markdown: string;
  actorUserId: string;
}

export interface SiteSettingsService {
  getCodeReadme(): Promise<CodeReadmeSetting>;
  /** Stores the README; whitespace-only input clears it. */
  setCodeReadme(input: SetCodeReadmeInput): Promise<CodeReadmeSetting>;
}

const EMPTY_CODE_README: CodeReadmeSetting = { markdown: "", updatedAt: null, updatedBy: null };

export function createSiteSettingsService(database: Database): SiteSettingsService {
  const key = megaSiteSettingKeys.CODE_README;

  async function getCodeReadme(): Promise<CodeReadmeSetting> {
    const [row] = await database
      .select()
      .from(megaSiteSettings)
      .where(eq(megaSiteSettings.key, key))
      .limit(1);
    if (!row) return { ...EMPTY_CODE_README };
    return {
      markdown: row.value,
      updatedAt: row.updatedAt.toISOString(),
      updatedBy: row.updatedBy,
    };
  }

  async function setCodeReadme(input: SetCodeReadmeInput): Promise<CodeReadmeSetting> {
    const actorUserId = input.actorUserId.trim();
    if (!actorUserId) {
      throw new MegaUnauthorizedError("A signed-in session is required");
    }
    if (typeof input.markdown !== "string") {
      throw new MegaBadRequestError("README markdown must be a string");
    }
    if (input.markdown.length > CODE_README_MAX_LENGTH) {
      throw new MegaBadRequestError(
        `README markdown exceeds ${CODE_README_MAX_LENGTH} characters`,
      );
    }

    type ClientLike = { query: (text: string, values?: unknown[]) => Promise<unknown>; release: () => void };
    type PoolLike = { connect?: () => Promise<ClientLike> };
    const injectedPool = (database as unknown as { $client?: PoolLike }).$client;
    const client: ClientLike = typeof injectedPool?.connect === "function"
      ? await injectedPool.connect()
      : await getPool().connect();
    try {
      await client.query("begin");
      if (!input.markdown.trim()) {
        await client.query(`delete from mega_site_settings where key = $1`, [key]);
      } else {
        await client.query(
          `insert into mega_site_settings (key, value, updated_by, created_at, updated_at)
           values ($1, $2, $3, now(), now())
           on conflict (key) do update set value = excluded.value,
             updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
          [key, input.markdown, actorUserId],
        );
      }
      await client.query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_ref, result, reason_code)
         values (md5(random()::text), $1, 'user', 'code_readme.write', 'code_readme', 'success', $2)`,
        [actorUserId, input.markdown.trim() ? "WRITE" : "CLEAR"],
      );
      await client.query("commit");
    } catch (error) {
      try { await client.query("rollback"); } catch { /* already closed */ }
      throw error;
    } finally {
      client.release();
    }
    return getCodeReadme();
  }

  return { getCodeReadme, setCodeReadme };
}
