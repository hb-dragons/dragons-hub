import { z } from "zod";
import type { UIMessage, UIMessageChunk } from "ai";
import { defineTool, type ChatTool } from "../tool-kit";
import { logger } from "../../config/logger";
import {
  recordChatbotTurn,
  type ChatbotTurnRecord,
} from "../../services/assistant/chatbot-turn.service";

/**
 * How a club Q&A turn gets logged (#430).
 *
 * "Could not answer" is the model's own call, made through a tool rather than
 * guessed from its prose: the system prompt tells it to call `report_unanswered`
 * before saying it lacks the information. The tool does nothing itself; its
 * presence among the turn's tool calls is the flag.
 *
 * The tool is server bookkeeping, not something the member did, so its chunks
 * are stripped from the UI stream (`hideToolChunks`). That keeps every client —
 * including app builds already in the stores, which would otherwise render a
 * "Vereinsdaten geprüft" chip for it — unchanged, and keeps it out of the
 * per-message part budget the chat contract enforces.
 */

export const UNANSWERED_TOOL_NAME = "report_unanswered";

export const reportUnansweredTool: ChatTool = defineTool(
  UNANSWERED_TOOL_NAME,
  "Record that this club question could not be answered from the tools or the provided context. Call it once, before telling the user you don't have the information. Never call it for off-topic questions you decline.",
  z.object({}),
  async () => ({ recorded: true }),
);

/** Drops every chunk belonging to a call of one of `toolNames` from a UI message stream. */
export function hideToolChunks(
  stream: ReadableStream<UIMessageChunk>,
  toolNames: readonly string[],
): ReadableStream<UIMessageChunk> {
  const hidden = new Set<string>();
  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        if ("toolCallId" in chunk) {
          if ("toolName" in chunk && toolNames.includes(chunk.toolName)) hidden.add(chunk.toolCallId);
          if (hidden.has(chunk.toolCallId)) return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
}

/** The text of the latest user message: the question this turn answers. */
export function lastUserQuestion(messages: UIMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role !== "user") continue;
    const text = m.parts
      .flatMap((p) => (p.type === "text" ? [p.text] : []))
      .join("\n")
      .trim();
    return text || null;
  }
  return null;
}

/** The slice of a finished `streamText` step the log reads. */
export interface FinishedStep {
  toolCalls: ReadonlyArray<{ toolName: string }>;
}

/**
 * The row for one finished turn. Built from tool *names* alone — the steps'
 * inputs and outputs are never read — so a value a tool returned cannot reach
 * the table.
 */
export function turnRecord(opts: {
  question: string;
  steps: ReadonlyArray<FinishedStep>;
  locale?: string;
}): ChatbotTurnRecord {
  const called = opts.steps.flatMap((s) => s.toolCalls.map((c) => c.toolName));
  return {
    question: opts.question,
    toolNames: called.filter((n) => n !== UNANSWERED_TOOL_NAME),
    unanswered: called.includes(UNANSWERED_TOOL_NAME),
    locale: opts.locale ?? null,
  };
}

/**
 * Writes the turn and swallows any failure: the answer has already streamed,
 * and a lost log row must never surface as a chat error.
 */
export async function logChatbotTurn(opts: {
  messages: UIMessage[];
  steps: ReadonlyArray<FinishedStep>;
  locale?: string;
}): Promise<void> {
  try {
    const question = lastUserQuestion(opts.messages);
    if (!question) return;
    await recordChatbotTurn(turnRecord({ question, steps: opts.steps, locale: opts.locale }));
  } catch (err) {
    logger.warn({ err }, "Failed to log chatbot turn");
  }
}
