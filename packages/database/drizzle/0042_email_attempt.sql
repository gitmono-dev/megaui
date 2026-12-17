-- Preserve any pre-0042 rows without guessing a request. The sentinel
-- cannot match a SHA-256 hex fingerprint. New claims must supply all fields.
ALTER TABLE "internal_email_idempotency" ADD COLUMN "request_fingerprint" text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE "internal_email_idempotency" ADD COLUMN "provider" text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE "internal_email_idempotency" ADD COLUMN "attempt_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "internal_email_idempotency"
  ALTER COLUMN "request_fingerprint" DROP DEFAULT,
  ALTER COLUMN "provider" DROP DEFAULT,
  ALTER COLUMN "attempt_count" DROP DEFAULT;
