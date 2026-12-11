import type { ChatbotUnansweredList, KnowledgeAccess, KnowledgeEntry } from "@dragons/shared";
import type {
  ChatbotUnansweredQuery,
  KnowledgeEntryBody,
  KnowledgeEntryUpdate,
} from "@dragons/contracts";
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

    /** All club knowledge entries, by category and title. */
    knowledge(): Promise<KnowledgeEntry[]> {
      return client.get("/admin/assistant/knowledge");
    },

    createKnowledge(body: KnowledgeEntryBody): Promise<KnowledgeEntry> {
      return client.post("/admin/assistant/knowledge", body);
    },

    updateKnowledge(id: number, patch: KnowledgeEntryUpdate): Promise<KnowledgeEntry> {
      return client.patch(`/admin/assistant/knowledge/${id}`, patch);
    },

    deleteKnowledge(id: number): Promise<{ success: true }> {
      return client.delete(`/admin/assistant/knowledge/${id}`);
    },
    /** Who read a sensitive entry through the assistant, newest first. */
    knowledgeAccess(id: number): Promise<KnowledgeAccess[]> {
      return client.get(`/admin/assistant/knowledge/${id}/access`);
    },
  };
}
