CREATE TABLE "mega_bot_grant_resources" (
	"id" text PRIMARY KEY NOT NULL,
	"grant_id" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mega_bot_grant_resources_type_check" CHECK ("mega_bot_grant_resources"."resource_type" in ('doc', 'channel'))
);
--> statement-breakpoint
CREATE TABLE "mega_bot_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"bot_id" text NOT NULL,
	"user_id" text NOT NULL,
	"label" text,
	"grant_prefix" varchar(32) NOT NULL,
	"grant_hash" varchar(64) NOT NULL,
	"scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"path_prefixes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"resource_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mega_bot_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"bot_id" text NOT NULL,
	"label" text,
	"token_prefix" varchar(32) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"created_by" text NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mega_bots" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'active' NOT NULL,
	"allowed_scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"allowed_path_prefixes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"disabled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mega_bots_status_check" CHECK ("mega_bots"."status" in ('active', 'disabled'))
);
--> statement-breakpoint
ALTER TABLE "mega_doc_versions" ADD COLUMN "actor_bot_id" text;--> statement-breakpoint
ALTER TABLE "mega_docs" ADD COLUMN "actor_bot_id" text;--> statement-breakpoint
ALTER TABLE "mega_docs" ADD COLUMN "bot_write_epoch" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "mega_docs" ADD COLUMN "body_revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "mega_messages" ADD COLUMN "actor_bot_id" text;--> statement-breakpoint
ALTER TABLE "mega_bot_grant_resources" ADD CONSTRAINT "mega_bot_grant_resources_grant_id_mega_bot_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."mega_bot_grants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_bot_grants" ADD CONSTRAINT "mega_bot_grants_bot_id_mega_bots_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."mega_bots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_bot_grants" ADD CONSTRAINT "mega_bot_grants_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_bot_tokens" ADD CONSTRAINT "mega_bot_tokens_bot_id_mega_bots_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."mega_bots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_bot_tokens" ADD CONSTRAINT "mega_bot_tokens_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_bots" ADD CONSTRAINT "mega_bots_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mega_bot_grant_resources_grant_type_id_uidx" ON "mega_bot_grant_resources" USING btree ("grant_id","resource_type","resource_id");--> statement-breakpoint
CREATE INDEX "mega_bot_grant_resources_grant_idx" ON "mega_bot_grant_resources" USING btree ("grant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mega_bot_grants_grant_hash_uidx" ON "mega_bot_grants" USING btree ("grant_hash");--> statement-breakpoint
CREATE INDEX "mega_bot_grants_user_created_idx" ON "mega_bot_grants" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "mega_bot_grants_bot_revoked_idx" ON "mega_bot_grants" USING btree ("bot_id","revoked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mega_bot_tokens_token_hash_uidx" ON "mega_bot_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "mega_bot_tokens_bot_revoked_idx" ON "mega_bot_tokens" USING btree ("bot_id","revoked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mega_bots_slug_uidx" ON "mega_bots" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "mega_bots_status_created_idx" ON "mega_bots" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "mega_doc_versions" ADD CONSTRAINT "mega_doc_versions_actor_bot_id_mega_bots_id_fk" FOREIGN KEY ("actor_bot_id") REFERENCES "public"."mega_bots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_docs" ADD CONSTRAINT "mega_docs_actor_bot_id_mega_bots_id_fk" FOREIGN KEY ("actor_bot_id") REFERENCES "public"."mega_bots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_messages" ADD CONSTRAINT "mega_messages_actor_bot_id_mega_bots_id_fk" FOREIGN KEY ("actor_bot_id") REFERENCES "public"."mega_bots"("id") ON DELETE set null ON UPDATE no action;