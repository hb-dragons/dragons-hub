import { and, desc, eq, gte, isNull, or } from "drizzle-orm";
import { knowledgeAccessLog, knowledgeEntries } from "@dragons/db/schema";
import { satisfiesRole } from "@dragons/shared";
import type { KnowledgeAccess, RoleName } from "@dragons/shared";
import { getDb } from "../../config/database";
import { AppError } from "../../app-error";
import { ENTRY_ORDER, audienceCondition, type KnowledgeReader } from "./knowledge.service";

/**
 * Sensitive knowledge entries (#436), the cabinet PIN being the driving case.
 *
 * Their values never go into a prompt. A reader whose role may read them gets
 * the titles; the value comes from `readSecretEntry`, which checks the role and
 * the entry's audience again from the session, and writes an audit row before
 * it returns anything. Nothing here logs: the value must reach no log line.
 */

/** Roles that may read a sensitive value at all; the entry's audience still applies. */
const SECRET_READER_ROLES: RoleName[] = ["coach", "teamManager", "admin"];

export function canReadSecrets(roles: RoleName[]): boolean {
  const user = { role: roles.join(",") };
  return SECRET_READER_ROLES.some((r) => satisfiesRole(user, r));
}

export interface SensitiveTitle {
  id: number;
  title: string;
  category: string;
}

/** Who reads a value, as the audit trail names them. */
export interface SecretReaderIdentity {
  userId: string;
  userName: string | null;
}

class SecretEntryUnavailableError extends AppError {
  constructor() {
    // One message for every refusal, so the reply does not reveal whether the
    // id exists, is someone else's, or has expired.
    super("This entry is not available.", "SECRET_ENTRY_UNAVAILABLE", 403);
  }
}

/** Sensitive, unexpired on `today`, and inside the reader's audience. */
function readableBy(reader: KnowledgeReader, today: string) {
  return and(
    eq(knowledgeEntries.sensitive, true),
    or(isNull(knowledgeEntries.validUntil), gte(knowledgeEntries.validUntil, today)),
    audienceCondition(reader),
  );
}

/** The titles of the sensitive entries this reader may open; empty without the role. */
export async function sensitiveTitlesFor(
  reader: KnowledgeReader,
  today: string,
): Promise<SensitiveTitle[]> {
  if (!canReadSecrets(reader.roles)) return [];
  return getDb()
    .select({ id: knowledgeEntries.id, title: knowledgeEntries.title, category: knowledgeEntries.category })
    .from(knowledgeEntries)
    .where(readableBy(reader, today))
    .orderBy(...ENTRY_ORDER);
}

/**
 * The value of one sensitive entry. Every call writes an audit row first,
 * granted or denied; a denied call then throws, the same way for every reason.
 */
export async function readSecretEntry(
  reader: KnowledgeReader,
  entryId: number,
  who: SecretReaderIdentity,
  today: string,
): Promise<{ title: string; value: string }> {
  const [entry] = canReadSecrets(reader.roles)
    ? await getDb()
        .select({ title: knowledgeEntries.title, body: knowledgeEntries.body })
        .from(knowledgeEntries)
        .where(and(eq(knowledgeEntries.id, entryId), readableBy(reader, today)))
        .limit(1)
    : [];

  await getDb().insert(knowledgeAccessLog).values({
    entryId,
    userId: who.userId,
    userName: who.userName,
    granted: entry !== undefined,
  });

  if (!entry) throw new SecretEntryUnavailableError();
  return { title: entry.title, value: entry.body };
}

/** One entry's access trail, newest first, for admins. */
export async function listSecretAccess(entryId: number): Promise<KnowledgeAccess[]> {
  const rows = await getDb()
    .select({
      userId: knowledgeAccessLog.userId,
      userName: knowledgeAccessLog.userName,
      granted: knowledgeAccessLog.granted,
      createdAt: knowledgeAccessLog.createdAt,
    })
    .from(knowledgeAccessLog)
    .where(eq(knowledgeAccessLog.entryId, entryId))
    .orderBy(desc(knowledgeAccessLog.createdAt), desc(knowledgeAccessLog.id));
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}
