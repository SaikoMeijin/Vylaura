CREATE TYPE "public"."service_gender" AS ENUM('male', 'female', 'unisex');--> statement-breakpoint
ALTER TABLE "service" DROP COLUMN IF EXISTS "category";