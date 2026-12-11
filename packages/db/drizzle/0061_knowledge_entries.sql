CREATE TABLE "knowledge_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" varchar(200) NOT NULL,
	"body" text NOT NULL,
	"category" varchar(60) NOT NULL,
	"audience_roles" text[] DEFAULT '{}' NOT NULL,
	"audience_team_id" integer,
	"sensitive" boolean DEFAULT false NOT NULL,
	"valid_until" date,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "knowledge_entries" ADD CONSTRAINT "knowledge_entries_audience_team_id_teams_id_fk" FOREIGN KEY ("audience_team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;