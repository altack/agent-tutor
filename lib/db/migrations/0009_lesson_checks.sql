CREATE TABLE "lesson_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"learner_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"version" varchar(32) NOT NULL,
	"lesson_id" integer NOT NULL,
	"check_id" varchar(255) NOT NULL,
	"answers" jsonb NOT NULL,
	"result" jsonb,
	"shared_at" timestamp,
	"completed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP TABLE "quiz_results" CASCADE;--> statement-breakpoint
ALTER TABLE "lesson_checks" ADD CONSTRAINT "lesson_checks_learner_id_users_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_checks" ADD CONSTRAINT "lesson_checks_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lesson_checks_learner_idx" ON "lesson_checks" USING btree ("learner_id","course_id","lesson_id","check_id");