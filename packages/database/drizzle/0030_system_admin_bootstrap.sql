CREATE TABLE "system_admin_bootstrap" (
	"email_normalized" text PRIMARY KEY NOT NULL,
	"consumed_at" timestamp with time zone,
	"consumed_user_id" text
);
--> statement-breakpoint
CREATE TABLE "system_admin_bootstrap_seal" (
	"id" integer PRIMARY KEY NOT NULL,
	CONSTRAINT "system_admin_bootstrap_seal_id_check" CHECK ("system_admin_bootstrap_seal"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "system_admin_email_token" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"email_normalized" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "system_admin_login_proof" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"email_normalized" text NOT NULL,
	"method" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "system_admin_login_proof_method_check" CHECK ("system_admin_login_proof"."method" in ('feishu', 'legacy_verified', 'oauth_verified'))
);
--> statement-breakpoint
CREATE TABLE "system_admin_session" (
	"session_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "system_admin_bootstrap" ADD CONSTRAINT "system_admin_bootstrap_consumed_user_id_user_id_fk" FOREIGN KEY ("consumed_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system_admin_email_token" ADD CONSTRAINT "system_admin_email_token_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system_admin_login_proof" ADD CONSTRAINT "system_admin_login_proof_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system_admin_session" ADD CONSTRAINT "system_admin_session_session_id_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system_admin_session" ADD CONSTRAINT "system_admin_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "system_admin_email_token_email_user_idx" ON "system_admin_email_token" USING btree ("email_normalized","user_id");--> statement-breakpoint
CREATE INDEX "system_admin_login_proof_email_user_idx" ON "system_admin_login_proof" USING btree ("email_normalized","user_id");