ALTER TABLE "mega_releases" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mega_releases" ADD COLUMN "publisher_id" text;--> statement-breakpoint
ALTER TABLE "mega_releases" ADD CONSTRAINT "mega_releases_publisher_id_user_id_fk" FOREIGN KEY ("publisher_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Notes were created in the same transaction as the draft. Leave undated drafts without notes unknown.
UPDATE "mega_releases" AS release
SET "created_at" = notes.created_at
FROM (
  SELECT body_json->>'releaseId' AS release_id, min(created_at) AS created_at
  FROM mega_content WHERE container_type = 'release_note'
  GROUP BY body_json->>'releaseId'
) AS notes
WHERE release.id = notes.release_id;
