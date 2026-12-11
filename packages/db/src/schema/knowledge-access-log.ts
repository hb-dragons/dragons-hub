import { pgTable, serial, integer, text, boolean, timestamp, index } from "drizzle-orm/pg-core";

/**
 * Every read of a sensitive knowledge entry's value through the assistant
 * (#436): who asked, for which entry, when, and whether it was granted.
 *
 * Written before the value is returned, so a granted row exists for every
 * value that left the server. The value itself is never stored here.
 *
 * `entryId` carries no foreign key on purpose: a denied attempt may name an id
 * that does not exist, and the trail must outlive the entry it is about.
 * `userName` is the name at the time of the read, for the same reason.
 */
export const knowledgeAccessLog = pgTable(
  "knowledge_access_log",
  {
    id: serial("id").primaryKey(),
    entryId: integer("entry_id").notNull(),
    userId: text("user_id").notNull(),
    userName: text("user_name"),
    granted: boolean("granted").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    // The admin view reads one entry's trail, newest first.
    entryCreatedIdx: index("knowledge_access_log_entry_created_idx").on(table.entryId, table.createdAt),
  }),
);

export type KnowledgeAccessLogRow = typeof knowledgeAccessLog.$inferSelect;
