import { randomBytes } from "node:crypto";

import { getPool } from "@megaui/database";

const ASCII_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export interface FeishuLoginProofInput {
  readonly userId: string;
  readonly sessionId: string;
  readonly email: string;
}

/**
 * ADM-19: after a Feishu session marker is written, record the email from that
 * verification and, only when the user is already `system_admin`, a session credential.
 * This never changes `user.role`.
 */
export async function recordFeishuLoginProof(input: FeishuLoginProofInput): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("begin");
    const session = await client.query<{ impersonated_by: string | null }>(
      `select impersonated_by from "session" where id = $1`,
      [input.sessionId],
    );
    const impersonated = session.rows[0]?.impersonated_by;
    if (typeof impersonated === "string" && impersonated.trim() !== "") {
      await client.query("commit");
      return;
    }
    const same = await client.query<{ match: boolean; role: string | null }>(
      `select lower($1 COLLATE "C") = lower(email COLLATE "C") as match, role
         from "user" where id = $2`,
      [input.email, input.userId],
    );
    const row = same.rows[0];
    const emailOk = row?.match === true && input.email.length <= 320 && ASCII_EMAIL.test(input.email);
    if (!emailOk) {
      await client.query(
        `delete from system_admin_login_proof where user_id = $1 and method = 'feishu'`,
        [input.userId],
      );
      await client.query("commit");
      return;
    }
    await client.query(
      `insert into system_admin_login_proof (id, user_id, email_normalized, method)
       values ($1, $2, $3, 'feishu')`,
      [randomBytes(16).toString("hex"), input.userId, input.email],
    );
    if (row.role === "system_admin") {
      await client.query(
        `insert into system_admin_session (session_id, user_id) values ($1, $2)`,
        [input.sessionId, input.userId],
      );
    }
    await client.query("commit");
  } catch (error) {
    try { await client.query("rollback"); } catch { /* the caller deletes the session */ }
    throw error;
  } finally {
    client.release();
  }
}
