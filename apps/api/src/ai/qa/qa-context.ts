import { and, asc, eq } from "drizzle-orm";
import { leagues, teamEntries, teams, teamStaff } from "@dragons/db/schema";
import { parseRoles, teamDisplayName, todayInClubZone } from "@dragons/shared";
import type { RoleName, TeamStaffRole } from "@dragons/shared";
import { getDb } from "../../config/database";
import { getActiveSeason } from "../../services/admin/season.service";
import { logger } from "../../config/logger";
import {
  knowledgeForReader,
  type KnowledgeReader,
  type PromptKnowledge,
} from "../../services/assistant/knowledge.service";
import {
  sensitiveTitlesFor,
  type SensitiveTitle,
} from "../../services/assistant/secret-knowledge.service";

/** The fields of the session user the prompt needs. */
export interface QaUser {
  id?: string | null;
  name?: string | null;
  role?: string | null;
  personId?: number | null;
  /** The linked referee, which unlocks the referee duties tool. */
  refereeId?: number | null;
}

interface QaRosterTeam {
  name: string;
  /** The squad's federation id: what `find_matches` and `get_record` take as `teamApiId`. */
  teamApiId: number;
  leagueName: string | null;
}

export interface QaPromptContext {
  season: { name: string; startDate: string | null; endDate: string | null } | null;
  /** The club's own teams in the active season, in display order. */
  roster: QaRosterTeam[];
  user: {
    name: string | null;
    roles: RoleName[];
    /** Teams the user is staff on this season, through their linked staff person. */
    teams: (QaRosterTeam & { role: TeamStaffRole })[];
  };
  /** Club knowledge entries this user's audience admits (#434). */
  knowledge: PromptKnowledge[];
  /**
   * Titles of the sensitive entries this user may open with get_secret_entry
   * (#436); empty for a user whose role may not read sensitive values.
   */
  sensitiveTitles: SensitiveTitle[];
  /** The roles and teams the knowledge filters ran on, for the secret-entry tool to re-check. */
  reader: KnowledgeReader;
}

/**
 * Inlined knowledge past this many characters (about 30k tokens) is logged as
 * a warning: the point to move from inlining every entry to a search.
 */
export const KNOWLEDGE_WARN_CHARS = 120_000;

/**
 * Everything per-turn the club Q&A prompt states besides the date: the active
 * season, its own-club roster, and who is asking.
 *
 * A user's teams come from `team_staff` through the account's `personId` (ADR
 * 0009), limited to the active season's entries. An account with no person
 * link, or with no assignment this season, simply has no teams.
 */
export async function loadQaPromptContext(
  user: QaUser,
  now: Date = new Date(),
): Promise<QaPromptContext> {
  const base = {
    name: user.name?.trim() || null,
    roles: parseRoles(user.role),
  };
  const season = await getActiveSeason();
  if (!season) {
    return {
      season: null,
      roster: [],
      user: { ...base, teams: [] },
      ...(await loadKnowledge({ roles: base.roles, teamIds: [] }, now)),
    };
  }

  const rows = await getDb()
    .select({
      entryId: teamEntries.id,
      teamId: teams.id,
      name: teams.name,
      nameShort: teams.nameShort,
      customName: teamEntries.customName,
      teamApiId: teams.apiTeamPermanentId,
      leagueName: leagues.name,
    })
    .from(teamEntries)
    .innerJoin(teams, eq(teamEntries.teamId, teams.id))
    .leftJoin(leagues, eq(teamEntries.leagueId, leagues.id))
    .where(and(eq(teamEntries.seasonId, season.id), eq(teams.isOwnClub, true)))
    .orderBy(asc(teamEntries.displayOrder), asc(teams.name));

  const roster = new Map<number, QaRosterTeam>(
    rows.map((r) => [
      r.entryId,
      { name: teamDisplayName(r), teamApiId: r.teamApiId, leagueName: r.leagueName },
    ]),
  );

  const assignments =
    user.personId == null
      ? []
      : await getDb()
          .select({ entryId: teamStaff.teamEntryId, role: teamStaff.role })
          .from(teamStaff)
          .where(eq(teamStaff.personId, user.personId));

  // Walking the roster rather than the assignments keeps the club's display
  // order, and drops assignments to entries outside the active season.
  const roleByEntry = new Map(assignments.map((a) => [a.entryId, a.role]));
  const userTeams = [...roster].flatMap(([entryId, team]) => {
    const role = roleByEntry.get(entryId);
    return role ? [{ ...team, role }] : [];
  });

  return {
    season: { name: season.name, startDate: season.startDate, endDate: season.endDate },
    roster: [...roster.values()],
    user: { ...base, teams: userTeams },
    ...(await loadKnowledge(
      {
        roles: base.roles,
        teamIds: rows.filter((r) => roleByEntry.has(r.entryId)).map((r) => r.teamId),
      },
      now,
    )),
  };
}

/**
 * The knowledge entries this user may see, filtered on the server before the
 * prompt is built: an entry outside the user's audience never reaches the model.
 */
async function loadKnowledge(
  reader: KnowledgeReader,
  now: Date,
): Promise<Pick<QaPromptContext, "knowledge" | "sensitiveTitles" | "reader">> {
  const today = todayInClubZone(now);
  const [knowledge, sensitiveTitles] = await Promise.all([
    knowledgeForReader(reader, today),
    sensitiveTitlesFor(reader, today),
  ]);
  const chars = knowledge.reduce((n, k) => n + k.title.length + k.body.length, 0);
  if (chars > KNOWLEDGE_WARN_CHARS) {
    logger.warn(
      { entries: knowledge.length, chars },
      "Assistant knowledge inlined into the prompt is past the size threshold; time to move to search",
    );
  }
  return { knowledge, sensitiveTitles, reader };
}
