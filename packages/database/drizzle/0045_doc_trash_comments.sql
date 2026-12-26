ALTER TABLE "mega_doc_comments" ADD COLUMN "block_id" text;--> statement-breakpoint
ALTER TABLE "mega_docs" ADD COLUMN "purge_at" timestamp with time zone;--> statement-breakpoint
UPDATE "mega_docs" SET "purge_at" = now() + interval '90 days' WHERE "deleted_at" IS NOT NULL;
