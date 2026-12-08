CREATE TABLE IF NOT EXISTS "membership_redemption" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"invoice_item_id" uuid,
	"kind" "membership_benefit_kind" NOT NULL,
	"service_id" uuid,
	"amount" numeric(10, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "membership" ADD COLUMN "invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "membership" ADD COLUMN "haircuts_remaining" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "membership" ADD COLUMN "standard_picks_remaining" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "membership" ADD COLUMN "premium_picks_remaining" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "membership" ADD COLUMN "bill_discount_used" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "tier" "membership_tier" NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "duration_days" integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "free_haircuts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "standard_picks" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "premium_picks" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "haircut_allowance" numeric(10, 2) DEFAULT '299.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "standard_allowance" numeric(10, 2) DEFAULT '199.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "premium_allowance" numeric(10, 2) DEFAULT '349.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "bill_discount_amount" numeric(10, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "bill_discount_min_total" numeric(10, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD COLUMN "is_most_popular" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "membership_redemption" ADD CONSTRAINT "membership_redemption_membership_id_membership_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."membership"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "membership_redemption" ADD CONSTRAINT "membership_redemption_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoice"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "membership_redemption" ADD CONSTRAINT "membership_redemption_invoice_item_id_invoice_item_id_fk" FOREIGN KEY ("invoice_item_id") REFERENCES "public"."invoice_item"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "membership_redemption" ADD CONSTRAINT "membership_redemption_service_id_service_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."service"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "membership_redemption_membership_idx" ON "membership_redemption" USING btree ("membership_id","kind");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "membership_redemption_invoice_idx" ON "membership_redemption" USING btree ("invoice_id");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "membership" ADD CONSTRAINT "membership_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoice"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "membership_plan_tier_uq" ON "membership_plan" USING btree ("franchise_id","tier");