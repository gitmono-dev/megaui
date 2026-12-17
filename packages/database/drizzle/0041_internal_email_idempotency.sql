CREATE TABLE "internal_email_idempotency" (
	"idempotency_key" text PRIMARY KEY NOT NULL,
	"state" text NOT NULL
);
