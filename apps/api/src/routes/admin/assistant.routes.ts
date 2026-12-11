import { Hono } from "hono";
import { describeRoute, validator } from "hono-openapi";
import {
  chatbotUnansweredQuerySchema,
  knowledgeEntryBodySchema,
  knowledgeEntryIdParamSchema,
  knowledgeEntryUpdateSchema,
} from "@dragons/contracts";
import { requirePermission } from "../../middleware/rbac";
import { validationHook } from "../../middleware/validation";
import { listUnansweredQuestions } from "../../services/assistant/chatbot-turn.service";
import {
  createKnowledgeEntry,
  deleteKnowledgeEntry,
  listKnowledgeEntries,
  updateKnowledgeEntry,
} from "../../services/assistant/knowledge.service";
import { listSecretAccess } from "../../services/assistant/secret-knowledge.service";
import type { AppEnv } from "../../types";

const assistantRoutes = new Hono<AppEnv>();

// Admins only, like the knowledge entries this backlog feeds (#434): the
// questions are member input, and editing the assistant is an admin task.
assistantRoutes.get(
  "/assistant/unanswered",
  requirePermission("settings", "update"),
  validator("query", chatbotUnansweredQuerySchema, validationHook),
  describeRoute({
    description: "Questions the club assistant could not answer, newest first",
    tags: ["assistant"],
    responses: { 200: { description: "Success" }, 400: { description: "Bad request" } },
  }),
  async (c) => c.json(await listUnansweredQuestions(c.req.valid("query"))),
);

const entryNotFound = { error: "Knowledge entry not found", code: "NOT_FOUND" } as const;

/** Who saved an entry, for its "last saved by": the display name, else the user id. */
function savedByLabel(user: { name?: string | null; id?: string } | undefined): string {
  return user?.name?.trim() || user?.id || "unknown";
}

// Knowledge entries (#434). Admins only: an entry's audience is the
// assistant's access control, so writing one is an admin task.
assistantRoutes.get(
  "/assistant/knowledge",
  requirePermission("settings", "update"),
  describeRoute({
    description: "All club knowledge entries, by category and title",
    tags: ["assistant"],
    responses: { 200: { description: "Success" } },
  }),
  async (c) => c.json(await listKnowledgeEntries()),
);

assistantRoutes.post(
  "/assistant/knowledge",
  requirePermission("settings", "update"),
  validator("json", knowledgeEntryBodySchema, validationHook),
  describeRoute({
    description: "Create a club knowledge entry",
    tags: ["assistant"],
    responses: { 201: { description: "Created" }, 400: { description: "Bad request" } },
  }),
  async (c) =>
    c.json(await createKnowledgeEntry(c.req.valid("json"), savedByLabel(c.get("user"))), 201),
);

assistantRoutes.patch(
  "/assistant/knowledge/:id",
  requirePermission("settings", "update"),
  validator("param", knowledgeEntryIdParamSchema, validationHook),
  validator("json", knowledgeEntryUpdateSchema, validationHook),
  describeRoute({
    description: "Update a club knowledge entry",
    tags: ["assistant"],
    responses: {
      200: { description: "Success" },
      400: { description: "Bad request" },
      404: { description: "Knowledge entry not found" },
    },
  }),
  async (c) => {
    const entry = await updateKnowledgeEntry(
      c.req.valid("param").id,
      c.req.valid("json"),
      savedByLabel(c.get("user")),
    );
    return entry ? c.json(entry) : c.json(entryNotFound, 404);
  },
);

assistantRoutes.delete(
  "/assistant/knowledge/:id",
  requirePermission("settings", "update"),
  validator("param", knowledgeEntryIdParamSchema, validationHook),
  describeRoute({
    description: "Delete a club knowledge entry",
    tags: ["assistant"],
    responses: { 200: { description: "Success" }, 404: { description: "Knowledge entry not found" } },
  }),
  async (c) =>
    (await deleteKnowledgeEntry(c.req.valid("param").id))
      ? c.json({ success: true })
      : c.json(entryNotFound, 404),
);

assistantRoutes.get(
  "/assistant/knowledge/:id/access",
  requirePermission("settings", "update"),
  validator("param", knowledgeEntryIdParamSchema, validationHook),
  describeRoute({
    description: "Who read a sensitive knowledge entry through the assistant, newest first",
    tags: ["assistant"],
    responses: { 200: { description: "Success" } },
  }),
  async (c) => c.json(await listSecretAccess(c.req.valid("param").id)),
);

export { assistantRoutes };
