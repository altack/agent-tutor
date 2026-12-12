ALTER TABLE "course_snapshots" ADD COLUMN "changes" jsonb;--> statement-breakpoint
ALTER TABLE "progress" ADD COLUMN "version" varchar(32);--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "updated_from" varchar(32);--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "update_seen_at" timestamp;