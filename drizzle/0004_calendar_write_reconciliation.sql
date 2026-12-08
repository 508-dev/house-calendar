ALTER TABLE "delegated_calendar_writes" ADD COLUMN "calendar_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "delegated_calendar_writes" ADD COLUMN "payload_hash" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "delegated_calendar_writes" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
-- Earlier rows were recorded only after Google confirmed the write.
UPDATE "delegated_calendar_writes" SET "confirmed_at" = "created_at";--> statement-breakpoint
ALTER TABLE "delegated_calendar_writes" DROP CONSTRAINT "delegated_calendar_writes_site_id_event_id_pk";--> statement-breakpoint
ALTER TABLE "delegated_calendar_writes" ADD CONSTRAINT "delegated_calendar_writes_pk" PRIMARY KEY("site_id","calendar_id","event_id","user_id","payload_hash");--> statement-breakpoint
ALTER TABLE "delegated_calendar_writes" ALTER COLUMN "calendar_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "delegated_calendar_writes" ALTER COLUMN "payload_hash" DROP DEFAULT;
