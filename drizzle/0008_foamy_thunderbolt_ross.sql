CREATE TABLE "exam_bullet_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"rubric_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"challenge_id" uuid,
	"mode" varchar(20) NOT NULL,
	"intensity" varchar(20) NOT NULL,
	"time_limit_seconds" integer NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"submitted_at" timestamp with time zone,
	"bullets" jsonb,
	"tab_switch_count" integer DEFAULT 0 NOT NULL,
	"graded_points" jsonb,
	"score" integer,
	"max_marks" integer NOT NULL,
	"grading_provider" varchar(30),
	"grading_model" varchar(120),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exam_rubrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"creator_id" uuid NOT NULL,
	"source_asset_id" uuid,
	"preset_id" uuid,
	"question_text" text NOT NULL,
	"sample_answer" text,
	"points" jsonb NOT NULL,
	"max_marks" integer NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exam_university_presets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"creator_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"instructions" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exam_bullet_attempts" ADD CONSTRAINT "exam_bullet_attempts_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_bullet_attempts" ADD CONSTRAINT "exam_bullet_attempts_rubric_id_exam_rubrics_id_fk" FOREIGN KEY ("rubric_id") REFERENCES "public"."exam_rubrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_bullet_attempts" ADD CONSTRAINT "exam_bullet_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_rubrics" ADD CONSTRAINT "exam_rubrics_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_rubrics" ADD CONSTRAINT "exam_rubrics_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_rubrics" ADD CONSTRAINT "exam_rubrics_source_asset_id_assets_id_fk" FOREIGN KEY ("source_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_rubrics" ADD CONSTRAINT "exam_rubrics_preset_id_exam_university_presets_id_fk" FOREIGN KEY ("preset_id") REFERENCES "public"."exam_university_presets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_university_presets" ADD CONSTRAINT "exam_university_presets_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_university_presets" ADD CONSTRAINT "exam_university_presets_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exam_bullet_attempts_user_idx" ON "exam_bullet_attempts" USING btree ("user_id","group_id");--> statement-breakpoint
CREATE INDEX "exam_bullet_attempts_rubric_idx" ON "exam_bullet_attempts" USING btree ("rubric_id");--> statement-breakpoint
CREATE INDEX "exam_rubrics_group_status_idx" ON "exam_rubrics" USING btree ("group_id","status");--> statement-breakpoint
CREATE INDEX "exam_presets_group_idx" ON "exam_university_presets" USING btree ("group_id");