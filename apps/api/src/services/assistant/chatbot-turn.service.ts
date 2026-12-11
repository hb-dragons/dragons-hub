import { count, desc, eq, lt } from "drizzle-orm";
import { chatbotTurns } from "@dragons/db/schema";
import type { ChatbotUnansweredList } from "@dragons/shared";
import { getDb } from "../../config/database";

/**
 * The stored record of club Q&A turns (#430). Anonymous by design: what was
 * asked, which tools ran, whether the model gave up — see the table comment in
 * `packages/db/src/schema/chatbot-turns.ts` for what is deliberately left out.
 */

export interface ChatbotTurnRecord {
  question: string;
  /** Tool names in call order. Names only: arguments and results never reach the table. */
  toolNames: string[];
  unanswered: boolean;
  locale?: string | null;
}

export async function recordChatbotTurn(turn: ChatbotTurnRecord): Promise<void> {
  await getDb().insert(chatbotTurns).values({
    question: turn.question,
    toolNames: turn.toolNames,
    unanswered: turn.unanswered,
    locale: turn.locale ?? null,
  });
}

/** The admin backlog: questions the assistant could not answer, newest first. */
export async function listUnansweredQuestions(page: {
  limit: number;
  offset: number;
}): Promise<ChatbotUnansweredList> {
  const db = getDb();
  const where = eq(chatbotTurns.unanswered, true);
  const [rows, [totalRow]] = await Promise.all([
    db
      .select()
      .from(chatbotTurns)
      .where(where)
      .orderBy(desc(chatbotTurns.createdAt), desc(chatbotTurns.id))
      .limit(page.limit)
      .offset(page.offset),
    db.select({ total: count() }).from(chatbotTurns).where(where),
  ]);
  return {
    items: rows.map((r) => ({
      id: r.id,
      question: r.question,
      toolNames: r.toolNames,
      locale: r.locale,
      createdAt: r.createdAt.toISOString(),
    })),
    total: totalRow?.total ?? 0,
  };
}

/**
 * Deletes turns older than the retention window the Datenschutzerklärung
 * promises. No FK dependents and a low row count, so one delete does it.
 */
export async function cleanupOldChatbotTurns(retentionDays: number = 90): Promise<number> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - retentionDays);
  const deleted = await getDb()
    .delete(chatbotTurns)
    .where(lt(chatbotTurns.createdAt, cutoff))
    .returning({ id: chatbotTurns.id });
  return deleted.length;
}
