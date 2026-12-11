import {
  pgTable,
  serial,
  integer,
  varchar,
  text,
  boolean,
  date,
  timestamp,
} from "drizzle-orm/pg-core";
import type { RoleName } from "@dragons/shared";
import { teams } from "./teams";

/**
 * Club knowledge the assistant answers from (#434): where the ball cart is,
 * who to call about a locked hall, training times. Admins write it; members
 * read it only through the assistant.
 *
 * The audience is the access control. An entry reaches a user's prompt only
 * when the user holds one of `audienceRoles` (empty means every signed-in
 * member) and, with `audienceTeamId` set, is staff on that team this
 * season. Entries past `validUntil` and `sensitive` entries never reach a
 * prompt; a sensitive value is read through its own audited tool (#436).
 */
export const knowledgeEntries = pgTable("knowledge_entries", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 200 }).notNull(),
  /** Markdown. */
  body: text("body").notNull(),
  category: varchar("category", { length: 60 }).notNull(),
  audienceRoles: text("audience_roles").array().notNull().default([]).$type<RoleName[]>(),
  // `restrict`: deleting the team must not silently widen the entry to the
  // whole club, which is what a null here would mean.
  audienceTeamId: integer("audience_team_id").references(() => teams.id, { onDelete: "restrict" }),
  sensitive: boolean("sensitive").notNull().default(false),
  /** Last club day (Berlin) the entry holds; null means it does not expire. */
  validUntil: date("valid_until"),
  /** Name of the admin who last saved it. */
  updatedBy: text("updated_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type KnowledgeEntryRow = typeof knowledgeEntries.$inferSelect;
export type NewKnowledgeEntryRow = typeof knowledgeEntries.$inferInsert;
