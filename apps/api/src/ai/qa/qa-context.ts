import { and, asc, eq } from "drizzle-orm";
import { leagues, teamEntries, teams, teamStaff } from "@dragons/db/schema";
import { parseRoles, teamDisplayName } from "@dragons/shared";
import type { RoleName, TeamStaffRole } from "@dragons/shared";
import { getDb } from "../../config/database";
import { getActiveSeason } from "../../services/admin/season.service";

/** The fields of the session user the prompt needs. */
export interface QaUser {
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
}

/**
 * Everything per-turn the club Q&A prompt states besides the date: the active
 * season, its own-club roster, and who is asking.
 *
 * A user's teams come from `team_staff` through the account's `personId` (ADR
 * 0009), limited to the active season's entries. An account with no person
 * link, or with no assignment this season, simply has no teams.
 */
export async function loadQaPromptContext(user: QaUser): Promise<QaPromptContext> {
  const base = {
    name: user.name?.trim() || null,
    roles: parseRoles(user.role),
  };
  const season = await getActiveSeason();
  if (!season) return { season: null, roster: [], user: { ...base, teams: [] } };

  const rows = await getDb()
    .select({
      entryId: teamEntries.id,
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
  };
}
