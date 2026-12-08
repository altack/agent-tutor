CREATE TYPE "public"."review_status" AS ENUM('running', 'passed', 'needs_attention', 'failed');--> statement-breakpoint
CREATE TABLE "course_review_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"review_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"at" varchar(32) NOT NULL,
	"actor" varchar(16) NOT NULL,
	"kind" varchar(32) NOT NULL,
	"lesson_id" integer,
	"finding_id" varchar(32),
	"payload" jsonb NOT NULL,
	"prev_hash" varchar(64) NOT NULL,
	"hash" varchar(64) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "course_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"build_job_id" uuid,
	"version" varchar(50),
	"status" "review_status" DEFAULT 'running' NOT NULL,
	"reviewer_model" varchar(64) NOT NULL,
	"author_model" varchar(64) NOT NULL,
	"summary" jsonb,
	"head_hash" varchar(64),
	"event_count" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"finished_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "course_review_events" ADD CONSTRAINT "course_review_events_review_id_course_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."course_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_build_job_id_build_jobs_id_fk" FOREIGN KEY ("build_job_id") REFERENCES "public"."build_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "course_review_events_seq_idx" ON "course_review_events" USING btree ("review_id","seq");--> statement-breakpoint
CREATE INDEX "course_reviews_course_idx" ON "course_reviews" USING btree ("course_id","started_at");--> statement-breakpoint
-- Hand-written: the audit trail is append-only. Rows are never updated; they
-- go only when their review does, with the course (ON DELETE cascade). The
-- hash chain detects a change either way; this refuses the common one.
CREATE OR REPLACE FUNCTION "course_review_events_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'course_review_events is append-only';
END $$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "course_review_events_no_update" BEFORE UPDATE ON "course_review_events" FOR EACH ROW EXECUTE FUNCTION "course_review_events_append_only"();
