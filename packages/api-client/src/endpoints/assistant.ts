import type { ChatbotUnansweredList } from "@dragons/shared";
import type { ChatbotUnansweredQuery } from "@dragons/contracts";
import type { ApiClient } from "../client";

export function assistantEndpoints(client: ApiClient) {
  return {
    /** The questions the club assistant could not answer, newest first. */
    unanswered(query?: ChatbotUnansweredQuery): Promise<ChatbotUnansweredList> {
      return client.get(
        "/admin/assistant/unanswered",
        query as Record<string, string | number | boolean | undefined>,
      );
    },
  };
}
