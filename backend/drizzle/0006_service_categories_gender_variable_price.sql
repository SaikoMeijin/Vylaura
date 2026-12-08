CREATE TABLE IF NOT EXISTS "service_category" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"franchise_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "service" ADD COLUMN "category_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "service" ADD COLUMN "gender" "service_gender" DEFAULT 'unisex' NOT NULL;--> statement-breakpoint
ALTER TABLE "service" ADD COLUMN "is_price_variable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "service_combo" ADD COLUMN "gender" "service_gender" DEFAULT 'unisex' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "service_category" ADD CONSTRAINT "service_category_franchise_id_franchise_id_fk" FOREIGN KEY ("franchise_id") REFERENCES "public"."franchise"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "service_category_name_uq" ON "service_category" USING btree ("franchise_id","name");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "service" ADD CONSTRAINT "service_category_id_service_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_category"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "service_category_idx" ON "service" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "service_gender_idx" ON "service" USING btree ("franchise_id","gender");