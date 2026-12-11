import { streamText, stepCountIs, convertToModelMessages, createUIMessageStreamResponse } from "ai";
import type { UIMessage } from "ai";
import { chatbotModel } from "../../config/ai";
import { toAiSdkTools } from "../tool-kit";
import { qaToolsFor } from "./qa-tools";
import { buildClubQaSystemPrompt } from "./qa-system-prompt";
import { loadQaPromptContext, type QaPromptContext, type QaUser } from "./qa-context";
import type { ChatTool } from "../tool-kit";
import { SECRET_ENTRY_TOOL_NAME, secretEntryTool } from "./qa-secret-entry";
import { canReadSecrets } from "../../services/assistant/secret-knowledge.service";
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
  const loaded = await loadQaPromptContext(opts.user, opts.now);
  // Without a session user id there is no one to audit, so no secret-entry
  // tool; drop the titles with it so the prompt never names what it cannot fetch.
  const context = opts.user.id ? loaded : { ...loaded, sensitiveTitles: [] };
  const result = streamText({
    model: chatbotModel(),
    system: buildClubQaSystemPrompt({ locale: opts.locale, now: opts.now, context }),
    messages: await convertToModelMessages(opts.messages),
    // `reportUnansweredTool` and the secret-entry tool stay out of `qaToolsFor`:
    // that list is what clients render and what the part budget counts, and
    // these reach neither.
    tools: toAiSdkTools([...qaToolsFor(opts.user), ...serverOnlyTools(opts.user, context, opts.now)]),
    stopWhen: stepCountIs(QA_STEP_BUDGET),
    onFinish: ({ steps }) =>
      logChatbotTurn({ messages: opts.messages, steps, locale: opts.locale }),
  });
  return createUIMessageStreamResponse({
    stream: hideToolChunks(result.toUIMessageStream(), [
      UNANSWERED_TOOL_NAME,
      SECRET_ENTRY_TOOL_NAME,
    ]),
  });
}

/**
 * Tools the model may call whose chunks never reach the client. The secret
 * entry tool is offered only to a user whose role may read sensitive values;
 * everyone else gets neither it nor any sensitive title (#436).
 */
function serverOnlyTools(user: QaUser, context: QaPromptContext, now?: Date): ChatTool[] {
  const tools = [reportUnansweredTool];
  if (user.id && canReadSecrets(context.reader.roles)) {
    tools.push(
      secretEntryTool(
        context.reader,
        { userId: user.id, userName: user.name?.trim() || null },
        now,
      ),
    );
  }
  return tools;
}
