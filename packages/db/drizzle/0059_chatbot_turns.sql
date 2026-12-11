CREATE TABLE "chatbot_turns" (
	"id" serial PRIMARY KEY NOT NULL,
	"question" text NOT NULL,
	"tool_names" text[] DEFAULT '{}' NOT NULL,
	"unanswered" boolean DEFAULT false NOT NULL,
	"locale" varchar(15),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "chatbot_turns_unanswered_created_idx" ON "chatbot_turns" USING btree ("unanswered","created_at");--> statement-breakpoint
CREATE INDEX "chatbot_turns_created_idx" ON "chatbot_turns" USING btree ("created_at");