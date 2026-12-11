import type { RoleName } from "./rbac";

/**
 * A club Q&A question the assistant reported it could not answer (#430). The
 * row is anonymous: it carries what was asked, never who asked.
 */
export interface ChatbotUnansweredQuestion {
  id: number;
  question: string;
  /** Tools the model called before giving up, in call order. */
  toolNames: string[];
  locale: string | null;
  /** ISO 8601 instant. */
  createdAt: string;
}

/** `GET /admin/assistant/unanswered`: one page, newest first. */
export interface ChatbotUnansweredList {
  items: ChatbotUnansweredQuestion[];
  total: number;
}

/**
 * A club knowledge entry (#434), as the admin editor reads it. The assistant
 * answers from the entries a member's audience admits; `sensitive` ones never
 * reach a prompt.
 */
export interface KnowledgeEntry {
  id: number;
  title: string;
  /** Markdown. */
  body: string;
  category: string;
  /** Roles that may read it; empty means every signed-in member. */
  audienceRoles: RoleName[];
  /** A club team (`teams.id`) whose staff alone may read it; null for no team limit. */
  audienceTeamId: number | null;
  sensitive: boolean;
  /** Last Berlin day it holds (YYYY-MM-DD); null means it does not expire. */
  validUntil: string | null;
  updatedBy: string | null;
  /** ISO 8601 instant. */
  updatedAt: string;
}

/** One read of a sensitive knowledge entry through the assistant (#436). */
export interface KnowledgeAccess {
  userId: string;
  /** The reader's name when they read it; null when the account had none. */
  userName: string | null;
  /** False for a refused attempt: wrong role, outside the audience, expired. */
  granted: boolean;
  /** ISO 8601 instant. */
  createdAt: string;
}
