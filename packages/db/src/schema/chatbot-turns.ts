import { pgTable, serial, text, boolean, varchar, timestamp, index } from "drizzle-orm/pg-core";

/**
 * One row per club Q&A assistant turn (#430): what was asked, which tools the
 * model called, and whether it reported that it could not answer. The
 * unanswered rows are the admins' backlog for writing knowledge entries.
 *
 * Anonymous on purpose: no user id, no session, no IP. The backlog needs the
 * question, not who asked it, and a row nobody can tie to a person keeps the
 * Datenschutz text short and needs no cleanup when an account is deleted.
 *
 * Only tool *names* are stored, never their arguments or results, so the value
 * of a sensitive knowledge entry (#436) cannot end up here. Rows are pruned
 * after `CHATBOT_TURN_RETENTION_DAYS` by the worker's startup maintenance.
 */
export const chatbotTurns = pgTable(
  "chatbot_turns",
  {
    id: serial("id").primaryKey(),
    question: text("question").notNull(),
    toolNames: text("tool_names").array().notNull().default([]),
    unanswered: boolean("unanswered").notNull().default(false),
    locale: varchar("locale", { length: 15 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    // The admin backlog reads unanswered rows newest first; pruning reads by age.
    unansweredIdx: index("chatbot_turns_unanswered_created_idx").on(table.unanswered, table.createdAt),
    createdIdx: index("chatbot_turns_created_idx").on(table.createdAt),
  }),
);

export type ChatbotTurn = typeof chatbotTurns.$inferSelect;
export type NewChatbotTurn = typeof chatbotTurns.$inferInsert;
