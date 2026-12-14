CREATE TABLE "mega_block_boards" (
	"doc_id" text NOT NULL,
	"block_id" text NOT NULL,
	"revision" integer NOT NULL,
	"scene" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mega_block_history" (
	"id" text PRIMARY KEY NOT NULL,
	"doc_id" text NOT NULL,
	"block_id" text NOT NULL,
	"revision" integer NOT NULL,
	"author_id" text,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mega_block_reactions" (
	"doc_id" text NOT NULL,
	"block_id" text NOT NULL,
	"user_id" text NOT NULL,
	"emoji" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mega_doc_desk" (
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mega_block_boards" ADD CONSTRAINT "mega_block_boards_doc_id_mega_docs_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."mega_docs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_block_history" ADD CONSTRAINT "mega_block_history_doc_id_mega_docs_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."mega_docs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_block_history" ADD CONSTRAINT "mega_block_history_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_block_reactions" ADD CONSTRAINT "mega_block_reactions_doc_id_mega_docs_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."mega_docs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_block_reactions" ADD CONSTRAINT "mega_block_reactions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mega_doc_desk" ADD CONSTRAINT "mega_doc_desk_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "block_board_key" ON "mega_block_boards" USING btree ("doc_id","block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "block_history_revision" ON "mega_block_history" USING btree ("doc_id","block_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "block_reaction_key" ON "mega_block_reactions" USING btree ("doc_id","block_id","user_id","emoji");--> statement-breakpoint
CREATE UNIQUE INDEX "doc_desk_key" ON "mega_doc_desk" USING btree ("user_id","key");