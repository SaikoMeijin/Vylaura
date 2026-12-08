ALTER TABLE "customer" ADD COLUMN "anonymised_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "customer_anonymised_idx" ON "customer" USING btree ("franchise_id","anonymised_at");