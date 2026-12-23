ALTER TABLE "assets" ADD COLUMN "index_status" varchar(20) DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "index_error" text;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "indexed_at" timestamp with time zone;