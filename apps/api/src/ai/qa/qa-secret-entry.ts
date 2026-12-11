import { z } from "zod";
import { todayInClubZone } from "@dragons/shared";
import { defineTool, type ChatTool } from "../tool-kit";
import {
  readSecretEntry,
  type SecretReaderIdentity,
} from "../../services/assistant/secret-knowledge.service";
import type { KnowledgeReader } from "../../services/assistant/knowledge.service";

/**
 * The tool behind sensitive knowledge entries (#436).
 *
 * Built per session from the server's own view of the user: the roles and
 * teams the knowledge filter ran on, and the session's user id. The model
 * supplies only the entry id; whether the value comes back is decided by
 * `readSecretEntry`, which audits every call.
 *
 * Like `report_unanswered` its chunks are stripped from the client stream, so
 * the raw value never lands in a client's stored transcript (which the client
 * sends back on every turn); the member sees it only in the model's answer.
 */
export const SECRET_ENTRY_TOOL_NAME = "get_secret_entry";

export function secretEntryTool(
  reader: KnowledgeReader,
  who: SecretReaderIdentity,
  /** A fixed instant for the expiry check; the call's own time when omitted. */
  now?: Date,
): ChatTool {
  return defineTool(
    SECRET_ENTRY_TOOL_NAME,
    "Read the value of one sensitive club entry listed under 'Sensitive club entries', by its id. Every read is logged.",
    z.strictObject({ entryId: z.number().int().positive() }),
    (i) => readSecretEntry(reader, i.entryId, who, todayInClubZone(now ?? new Date())),
  );
}
