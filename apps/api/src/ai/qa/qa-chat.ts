import { streamText, stepCountIs, convertToModelMessages, createUIMessageStreamResponse } from "ai";
import type { UIMessage } from "ai";
import { chatbotModel } from "../../config/ai";
import { toAiSdkTools } from "../tool-kit";
import { qaToolsFor } from "./qa-tools";
import { buildClubQaSystemPrompt } from "./qa-system-prompt";
import { loadQaPromptContext, type QaUser } from "./qa-context";
import {
  UNANSWERED_TOOL_NAME,
  hideToolChunks,
  logChatbotTurn,
  reportUnansweredTool,
} from "./qa-turn-log";

/**
 * Tool-calling steps one Q&A turn may take. Exported because
 * `chat-part-budget.test.ts` re-derives `qa.ts`'s per-message part bound from
 * it — raising this without raising that bound would dead-end the chat.
 */
export const QA_STEP_BUDGET = 5;

export async function streamClubQaChat(opts: {
  messages: UIMessage[];
  /** The signed-in user. The tool list and the prompt are gated on it. */
  user: QaUser;
  locale?: string;
  now?: Date;
}): Promise<Response> {
  const context = await loadQaPromptContext(opts.user, opts.now);
  const result = streamText({
    model: chatbotModel(),
    system: buildClubQaSystemPrompt({ locale: opts.locale, now: opts.now, context }),
    messages: await convertToModelMessages(opts.messages),
    // `reportUnansweredTool` stays out of `qaToolsFor`: that list is what
    // clients render and what the part budget counts, and this tool reaches
    // neither.
    tools: toAiSdkTools([...qaToolsFor(opts.user), reportUnansweredTool]),
    stopWhen: stepCountIs(QA_STEP_BUDGET),
    onFinish: ({ steps }) =>
      logChatbotTurn({ messages: opts.messages, steps, locale: opts.locale }),
  });
  return createUIMessageStreamResponse({
    stream: hideToolChunks(result.toUIMessageStream(), UNANSWERED_TOOL_NAME),
  });
}
