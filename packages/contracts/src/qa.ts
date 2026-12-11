import { z } from "zod";
import { ROLE_NAMES, dateSchema } from "@dragons/shared";
import { chatBodySchema } from "./chat-body";
import { idParamSchema } from "./common";

/**
 * Per-message part bound for the club Q&A chat.
 *
 * This is the route's theoretical maximum, not an estimate. `qa-chat.ts` runs
 * `stopWhen: stepCountIs(QA_STEP_BUDGET)` (5) against the widest tool list
 * `qaToolsFor` gives (8 tools for a referee: `find_matches`, `get_record`,
 * `get_team_form`, `get_standings`, `get_venue`, `get_hall_times`,
 * `get_team_staff`, `get_my_referee_duties`), and a single step can add at
 * most:
 *
 *   1 `step-start` + 8 `tool-*` (all tools called in parallel)
 *   + 1 `text` + 1 `reasoning` = 11 parts
 *
 * 5 steps x 11 = 55. The bound only ever moves with the tool list: a client
 * still holding an older, smaller message stays valid. The earlier value of 20
 * was a deliberate under-estimate, kept on the grounds that a three-tool
 * club-info chat does not fan out that far in practice. That traded a cheap
 * number for an expensive failure: a rejected assistant message is
 * unrecoverable from the client — `useChat` keeps it in state and
 * `DefaultChatTransport` re-sends the whole list every turn, so the chat 400s
 * on every subsequent send until the page reloads. The tighter bound was also
 * not gating anything, since the route's real size limit is the `bodyLimit`
 * middleware. `apps/api/src/ai/chat-part-budget.test.ts` re-derives this from
 * the live step budget and tool list, so adding a tool or raising the step
 * count fails the build here rather than dead-ending the chat in production.
 * See `chat-body.ts` for why the bound is an explicit argument per route rather
 * than a shared constant.
 */
const MAX_PARTS_PER_MESSAGE = 55;

export const qaChatBodySchema = chatBodySchema({
  maxPartsPerMessage: MAX_PARTS_PER_MESSAGE,
  extra: { locale: z.string().min(2).max(15).optional() },
});

export type QaChatBody = z.infer<typeof qaChatBodySchema>;

/** `GET /admin/assistant/unanswered`: paging over the unanswered backlog. */
export const chatbotUnansweredQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ChatbotUnansweredQuery = z.input<typeof chatbotUnansweredQuerySchema>;

const knowledgeEntryFields = {
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(20_000),
  category: z.string().trim().min(1).max(60),
  audienceRoles: z
    .array(z.enum(ROLE_NAMES))
    .max(ROLE_NAMES.length)
    .refine((roles) => new Set(roles).size === roles.length, "Roles must be unique"),
  audienceTeamId: z.number().int().positive().nullable(),
  sensitive: z.boolean(),
  validUntil: dateSchema.nullable(),
};

/**
 * `POST /admin/assistant/knowledge`: a new knowledge entry. The audience is
 * the access control for the assistant (#434), so roles are checked against
 * the known role names rather than taken as free text. Left out, the audience
 * is every member, the entry is not sensitive and it does not expire.
 */
export const knowledgeEntryBodySchema = z.strictObject({
  ...knowledgeEntryFields,
  audienceRoles: knowledgeEntryFields.audienceRoles.default([]),
  audienceTeamId: knowledgeEntryFields.audienceTeamId.default(null),
  sensitive: knowledgeEntryFields.sensitive.default(false),
  validUntil: knowledgeEntryFields.validUntil.default(null),
});

export type KnowledgeEntryBody = z.input<typeof knowledgeEntryBodySchema>;

/**
 * `PATCH /admin/assistant/knowledge/:id`: any subset of the fields. Built from
 * the fields without their create defaults, so a field left out stays as it is.
 */
export const knowledgeEntryUpdateSchema = z
  .strictObject(knowledgeEntryFields)
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, "Nothing to update");

export type KnowledgeEntryUpdate = z.input<typeof knowledgeEntryUpdateSchema>;

/** `:id` of a knowledge entry. */
export const knowledgeEntryIdParamSchema = idParamSchema;
