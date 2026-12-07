CREATE TABLE "mega_issue_labels" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#5c7080' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mega_issue_milestones" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"due_date" text,
	"state" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mega_issue_milestones_state_check" CHECK ("mega_issue_milestones"."state" in ('open', 'closed'))
);
--> statement-breakpoint
CREATE TABLE "mega_issue_projects" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#106ba3' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mega_issue_projects_status_check" CHECK ("mega_issue_projects"."status" in ('active', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "mega_issue_types" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#106ba3' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mega_issue_priorities" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#5c7080' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"rank" integer DEFAULT 2 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "system_admin_email_token" ADD COLUMN "purpose" text DEFAULT 'self_verify' NOT NULL;--> statement-breakpoint
ALTER TABLE "system_admin_email_token" ADD COLUMN "invited_by_user_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "mega_issue_labels_name_uidx" ON "mega_issue_labels" USING btree ("name");--> statement-breakpoint
CREATE INDEX "mega_issue_labels_sort_idx" ON "mega_issue_labels" USING btree ("sort_order","name");--> statement-breakpoint
CREATE UNIQUE INDEX "mega_issue_milestones_title_uidx" ON "mega_issue_milestones" USING btree ("title");--> statement-breakpoint
CREATE INDEX "mega_issue_milestones_state_idx" ON "mega_issue_milestones" USING btree ("state","title");--> statement-breakpoint
CREATE UNIQUE INDEX "mega_issue_projects_name_uidx" ON "mega_issue_projects" USING btree ("name");--> statement-breakpoint
CREATE INDEX "mega_issue_projects_sort_idx" ON "mega_issue_projects" USING btree ("sort_order","name");--> statement-breakpoint
CREATE UNIQUE INDEX "mega_issue_types_key_uidx" ON "mega_issue_types" USING btree ("key");--> statement-breakpoint
CREATE INDEX "mega_issue_types_sort_idx" ON "mega_issue_types" USING btree ("sort_order","name");--> statement-breakpoint
CREATE UNIQUE INDEX "mega_issue_priorities_key_uidx" ON "mega_issue_priorities" USING btree ("key");--> statement-breakpoint
CREATE INDEX "mega_issue_priorities_rank_idx" ON "mega_issue_priorities" USING btree ("rank","key");--> statement-breakpoint
ALTER TABLE "system_admin_email_token" ADD CONSTRAINT "system_admin_email_token_invited_by_user_id_user_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system_admin_email_token" ADD CONSTRAINT "system_admin_email_token_purpose_check" CHECK ("system_admin_email_token"."purpose" in ('self_verify', 'admin_grant'));--> statement-breakpoint
INSERT INTO "mega_issue_types" ("id", "key", "name", "color", "description", "sort_order")
VALUES
  ('issue_type_task', 'task', 'Task', '#106ba3', 'A general unit of work or engineering task', 0),
  ('issue_type_bug', 'bug', 'Bug', '#cf222e', 'An unexpected defect or broken behavior', 1),
  ('issue_type_feature', 'feature', 'Feature', '#1a7f37', 'A new capability or product enhancement', 2)
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
INSERT INTO "mega_issue_priorities" ("id", "key", "name", "color", "description", "rank", "is_default")
VALUES
  ('issue_priority_p0', 'P0', 'P0 - Critical', '#cf222e', 'Urgent blocker requiring immediate resolution', 0, false),
  ('issue_priority_p1', 'P1', 'P1 - High', '#bf5700', 'High-priority item for the active cycle', 1, false),
  ('issue_priority_p2', 'P2', 'P2 - Medium', '#106ba3', 'Standard priority for planned work', 2, true),
  ('issue_priority_p3', 'P3', 'P3 - Low', '#5c7080', 'Lower urgency backlog item', 3, false),
  ('issue_priority_p4', 'P4', 'P4 - Trivial', '#8a9ba8', 'Nice-to-have polish or minor cleanup', 4, false)
ON CONFLICT ("key") DO NOTHING;