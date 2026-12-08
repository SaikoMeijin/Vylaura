CREATE TABLE "platform_admin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"supabase_uid" uuid,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "franchise" ADD COLUMN "gstin" text;--> statement-breakpoint
ALTER TABLE "franchise" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "franchise" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "franchise" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "franchise" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_admin_email_uq" ON "platform_admin" USING btree ("email");