import { getPool } from "@megaui/database";

export interface AuditCursor {
  readonly createdAt: string;
  readonly id: string;
}

export async function readSystemAdminAudit(input: {
  readonly limit?: number;
  readonly before?: AuditCursor;
}): Promise<{
  readonly rows: readonly {
    id: string;
    actor: string;
    action: string;
    target_ref: string | null;
    result: string;
    reason_code: string | null;
    request_id: string | null;
    created_at: string;
  }[];
  readonly nextCursor: AuditCursor | null;
}> {
  const limit = Math.min(input.limit ?? 50, 100);
  const result = await getPool().query<{
    id: string;
    actor_user_id: string;
    actor_kind: string;
    action: string;
    target_ref: string | null;
    result: string;
    reason_code: string | null;
    request_id: string | null;
    created_at: Date;
  }>(
    `select id, actor_user_id, actor_kind, action, target_ref, result, reason_code, request_id, created_at
       from system_admin_audit
      where ($1::timestamptz is null or (created_at, id) < ($1::timestamptz, $2))
      order by created_at desc, id desc limit $3`,
    [input.before?.createdAt ?? null, input.before?.id ?? "", limit + 1],
  );
  const rows = result.rows.slice(0, limit);
  return {
    rows: rows.map(row => ({
      id: row.id,
      actor: `${row.actor_kind}:${row.actor_user_id}`,
      action: row.action,
      target_ref: row.target_ref,
      result: row.result,
      reason_code: row.reason_code,
      request_id: row.request_id,
      created_at: row.created_at.toISOString(),
    })),
    nextCursor: result.rows.length > limit && rows.at(-1) ? {
      createdAt: rows.at(-1)!.created_at.toISOString(),
      id: rows.at(-1)!.id,
    } : null,
  };
}
