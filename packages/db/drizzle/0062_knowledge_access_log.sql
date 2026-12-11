CREATE TABLE "knowledge_access_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"entry_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"user_name" text,
	"granted" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "knowledge_access_log_entry_created_idx" ON "knowledge_access_log" USING btree ("entry_id","created_at");