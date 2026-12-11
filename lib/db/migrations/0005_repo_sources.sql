ALTER TYPE "public"."build_status" ADD VALUE 'fetching' BEFORE 'queued';--> statement-breakpoint
ALTER TABLE "course_sources" ADD COLUMN "detail" jsonb;