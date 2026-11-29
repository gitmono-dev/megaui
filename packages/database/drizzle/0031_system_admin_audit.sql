CREATE TABLE "system_admin_audit" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_user_id" text NOT NULL,
	"actor_kind" text NOT NULL,
	"action" text NOT NULL,
	"target_user_id" text,
	"target_ref" text,
	"result" text NOT NULL,
	"reason_code" text,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "system_admin_audit_result_check" CHECK ("system_admin_audit"."result" in ('success', 'rejected', 'upstream_failed', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE "system_admin_operation" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_user_id" text NOT NULL,
	"action" text NOT NULL,
	"target_ref" text,
	"request_fingerprint" text NOT NULL,
	"state" text NOT NULL,
	"recovery_json" jsonb,
	"result_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "system_admin_operation_state_check" CHECK ("system_admin_operation"."state" in ('reserved', 'succeeded', 'failed', 'unknown'))
);
--> statement-breakpoint
CREATE INDEX "system_admin_audit_created_id_idx" ON "system_admin_audit" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "system_admin_operation_created_id_idx" ON "system_admin_operation" USING btree ("created_at","id");