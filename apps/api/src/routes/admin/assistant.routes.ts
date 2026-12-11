import { Hono } from "hono";
import { describeRoute, validator } from "hono-openapi";
import { chatbotUnansweredQuerySchema } from "@dragons/contracts";
import { requirePermission } from "../../middleware/rbac";
import { validationHook } from "../../middleware/validation";
import { listUnansweredQuestions } from "../../services/assistant/chatbot-turn.service";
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

export { assistantRoutes };
