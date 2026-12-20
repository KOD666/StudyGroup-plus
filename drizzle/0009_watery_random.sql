CREATE TABLE "exam_acronyms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"creator_id" uuid NOT NULL,
	"acronym" varchar(32) NOT NULL,
	"expansion" text NOT NULL,
	"sentence" text NOT NULL,
	"asset_title" text NOT NULL,
	"source_page" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exam_acronyms" ADD CONSTRAINT "exam_acronyms_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_acronyms" ADD CONSTRAINT "exam_acronyms_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_acronyms" ADD CONSTRAINT "exam_acronyms_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exam_acronyms_group_idx" ON "exam_acronyms" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "exam_acronyms_asset_idx" ON "exam_acronyms" USING btree ("asset_id");