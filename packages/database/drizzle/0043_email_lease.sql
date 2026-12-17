ALTER TABLE "internal_email_idempotency" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "internal_email_idempotency" ADD COLUMN "lease_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "internal_email_idempotency" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;