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
