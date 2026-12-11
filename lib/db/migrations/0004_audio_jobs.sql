CREATE TYPE "public"."job_kind" AS ENUM('build', 'narrate');--> statement-breakpoint
ALTER TABLE "build_jobs" ADD COLUMN "kind" "job_kind" DEFAULT 'build' NOT NULL;--> statement-breakpoint
ALTER TABLE "build_jobs" ADD COLUMN "narrate" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "build_jobs" ADD COLUMN "scope" jsonb;--> statement-breakpoint
ALTER TABLE "build_jobs" ADD COLUMN "progress" jsonb;