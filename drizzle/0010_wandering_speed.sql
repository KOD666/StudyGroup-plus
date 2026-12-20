CREATE TABLE "exam_challenge_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"challenge_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"rubric_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"submitted_at" timestamp with time zone,
	"bullets" jsonb,
	"tab_switch_count" integer DEFAULT 0 NOT NULL,
	"graded_points" jsonb,
	"score" integer,
	"max_marks" integer NOT NULL,
	"total_seconds" integer,
	"grading_provider" varchar(30),
	"grading_model" varchar(120),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exam_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"rubric_id" uuid NOT NULL,
	"creator_id" uuid NOT NULL,
	"title" varchar(255) NOT NULL,
	"mode" varchar(20) NOT NULL,
	"intensity" varchar(20) NOT NULL,
	"start_time" timestamp with time zone NOT NULL,
	"window_minutes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lounge_ai_daily_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"usage_date" varchar(10) NOT NULL,
	"call_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exam_challenge_attempts" ADD CONSTRAINT "exam_challenge_attempts_challenge_id_exam_challenges_id_fk" FOREIGN KEY ("challenge_id") REFERENCES "public"."exam_challenges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_challenge_attempts" ADD CONSTRAINT "exam_challenge_attempts_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_challenge_attempts" ADD CONSTRAINT "exam_challenge_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_challenge_attempts" ADD CONSTRAINT "exam_challenge_attempts_rubric_id_exam_rubrics_id_fk" FOREIGN KEY ("rubric_id") REFERENCES "public"."exam_rubrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_challenges" ADD CONSTRAINT "exam_challenges_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_challenges" ADD CONSTRAINT "exam_challenges_rubric_id_exam_rubrics_id_fk" FOREIGN KEY ("rubric_id") REFERENCES "public"."exam_rubrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_challenges" ADD CONSTRAINT "exam_challenges_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lounge_ai_daily_usage" ADD CONSTRAINT "lounge_ai_daily_usage_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "exam_challenge_attempts_user_challenge_idx" ON "exam_challenge_attempts" USING btree ("user_id","challenge_id");--> statement-breakpoint
CREATE INDEX "exam_challenge_attempts_leaderboard_idx" ON "exam_challenge_attempts" USING btree ("challenge_id","score","total_seconds");--> statement-breakpoint
CREATE INDEX "exam_challenges_group_start_idx" ON "exam_challenges" USING btree ("group_id","start_time");--> statement-breakpoint
CREATE UNIQUE INDEX "lounge_ai_daily_usage_group_date_idx" ON "lounge_ai_daily_usage" USING btree ("group_id","usage_date");