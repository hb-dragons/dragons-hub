import { and, arrayOverlaps, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { knowledgeEntries, teams } from "@dragons/db/schema";
import type { KnowledgeEntryRow } from "@dragons/db/schema";
import { satisfiesRole } from "@dragons/shared";
import type { KnowledgeEntry, RoleName } from "@dragons/shared";
import type { knowledgeEntryBodySchema, KnowledgeEntryUpdate } from "@dragons/contracts";
import type { z } from "zod";
import { getDb } from "../../config/database";
import { AppError } from "../../app-error";

/**
 * Club knowledge for the assistant (#434): admin CRUD, and the audience filter
 * that decides which entries reach a member's prompt. That filter is the
 * access control; the prompt only ever holds what it returns.
 */

/** A create body after the contract has applied its defaults. */
type KnowledgeEntryInput = z.output<typeof knowledgeEntryBodySchema>;

/** One order for the admin list and the prompt, so the two never drift apart. */
export const ENTRY_ORDER = [
  asc(knowledgeEntries.category),
  asc(knowledgeEntries.title),
  asc(knowledgeEntries.id),
] as const;

/** Who reads: their roles, and the teams (`teams.id`) they are staff on this season. */
export interface KnowledgeReader {
  roles: RoleName[];
  teamIds: number[];
}

/** What the prompt holds of an entry. */
export interface PromptKnowledge {
  title: string;
  category: string;
  body: string;
  /**
   * No role and no team limit: the entry reads the same for every member, so
   * the prompt can place it in the prefix all users share.
   */
  forEveryone: boolean;
}

class UnknownAudienceTeamError extends AppError {
  constructor() {
    super("The audience team is not one of the club's teams.", "UNKNOWN_AUDIENCE_TEAM", 400);
  }
}

function toDto(row: KnowledgeEntryRow): KnowledgeEntry {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    category: row.category,
    audienceRoles: row.audienceRoles,
    audienceTeamId: row.audienceTeamId,
    sensitive: row.sensitive,
    validUntil: row.validUntil,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** A team limit must name one of the club's own teams. */
async function assertOwnTeam(teamId: number | null | undefined): Promise<void> {
  if (teamId == null) return;
  const [row] = await getDb()
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.id, teamId), eq(teams.isOwnClub, true)))
    .limit(1);
  if (!row) throw new UnknownAudienceTeamError();
}

export async function listKnowledgeEntries(): Promise<KnowledgeEntry[]> {
  const rows = await getDb()
    .select()
    .from(knowledgeEntries)
    .orderBy(...ENTRY_ORDER);
  return rows.map(toDto);
}

export async function createKnowledgeEntry(
  input: KnowledgeEntryInput,
  updatedBy: string,
): Promise<KnowledgeEntry> {
  await assertOwnTeam(input.audienceTeamId);
  const [row] = await getDb()
    .insert(knowledgeEntries)
    .values({ ...input, updatedBy })
    .returning();
  return toDto(row!);
}

export async function updateKnowledgeEntry(
  id: number,
  patch: KnowledgeEntryUpdate,
  updatedBy: string,
): Promise<KnowledgeEntry | null> {
  await assertOwnTeam(patch.audienceTeamId);
  const [row] = await getDb()
    .update(knowledgeEntries)
    .set({ ...patch, updatedBy, updatedAt: new Date() })
    .where(eq(knowledgeEntries.id, id))
    .returning();
  return row ? toDto(row) : null;
}

export async function deleteKnowledgeEntry(id: number): Promise<boolean> {
  const rows = await getDb()
    .delete(knowledgeEntries)
    .where(eq(knowledgeEntries.id, id))
    .returning({ id: knowledgeEntries.id });
  return rows.length > 0;
}


/**
 * The audience condition for a reader: an entry with no roles admits every
 * role, one with roles admits a reader holding any of them; an entry with a
 * team admits only that team's staff. Both must hold.
 */
export function audienceCondition(reader: KnowledgeReader): SQL | undefined {
  // Admins edit every entry, so every audience admits them.
  if (satisfiesRole({ role: reader.roles.join(",") }, "admin")) return undefined;
  const noRoles = sql`cardinality(${knowledgeEntries.audienceRoles}) = 0`;
  const roleMatch =
    reader.roles.length === 0
      ? noRoles
      : or(noRoles, arrayOverlaps(knowledgeEntries.audienceRoles, reader.roles))!;
  const teamMatch =
    reader.teamIds.length === 0
      ? isNull(knowledgeEntries.audienceTeamId)
      : or(
          isNull(knowledgeEntries.audienceTeamId),
          inArray(knowledgeEntries.audienceTeamId, reader.teamIds),
        )!;
  return and(roleMatch, teamMatch);
}

/**
 * The entries a reader may see in the prompt on Berlin day `today`: audience
 * admitted, not expired, and not sensitive (a sensitive value never goes into
 * a prompt; #436 serves it through an audited tool).
 */
export async function knowledgeForReader(
  reader: KnowledgeReader,
  today: string,
): Promise<PromptKnowledge[]> {
  return getDb()
    .select({
      title: knowledgeEntries.title,
      category: knowledgeEntries.category,
      body: knowledgeEntries.body,
      forEveryone: sql<boolean>`cardinality(${knowledgeEntries.audienceRoles}) = 0 and ${knowledgeEntries.audienceTeamId} is null`,
    })
    .from(knowledgeEntries)
    .where(
      and(
        eq(knowledgeEntries.sensitive, false),
        or(isNull(knowledgeEntries.validUntil), gte(knowledgeEntries.validUntil, today)),
        audienceCondition(reader),
      ),
    )
    .orderBy(...ENTRY_ORDER);
}
