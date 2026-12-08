CREATE TYPE "public"."membership_benefit_kind" AS ENUM('haircut', 'standard', 'premium', 'bill_discount');--> statement-breakpoint
CREATE TYPE "public"."membership_tier" AS ENUM('silver', 'gold', 'royal');--> statement-breakpoint
ALTER TYPE "public"."invoice_item_type" ADD VALUE 'membership';--> statement-breakpoint
ALTER TABLE "service" ADD COLUMN "is_basic_haircut" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "service" ADD COLUMN "in_standard_pool" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "service" ADD COLUMN "in_premium_pool" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_item" ADD COLUMN "membership_plan_id" uuid;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "invoice_item_membership_plan_idx" ON "invoice_item" USING btree ("membership_plan_id");--> statement-breakpoint
ALTER TABLE "membership" DROP COLUMN IF EXISTS "remaining_services";--> statement-breakpoint
ALTER TABLE "membership_plan" DROP COLUMN IF EXISTS "duration_months";--> statement-breakpoint
ALTER TABLE "membership_plan" DROP COLUMN IF EXISTS "discount_percent";--> statement-breakpoint
ALTER TABLE "membership_plan" DROP COLUMN IF EXISTS "free_services";