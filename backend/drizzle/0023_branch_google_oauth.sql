ALTER TABLE "branch" ADD COLUMN "google_refresh_token" text;--> statement-breakpoint
ALTER TABLE "branch" ADD COLUMN "google_connected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "branch" ADD COLUMN "google_account_email" text;--> statement-breakpoint
ALTER TABLE "branch" ADD COLUMN "google_connection_error" text;