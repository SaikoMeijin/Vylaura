ALTER TABLE "invoice" ADD COLUMN "payment_split" jsonb;--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "entered_at" timestamp with time zone;