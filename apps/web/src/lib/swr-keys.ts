import type { NormalizedRefereeGamesQuery } from "./referee-games-query";

export const SWR_KEYS = {
  syncStatus: "/admin/sync/status",
  dashboardTodayMatches: (date: string) =>
    `/admin/matches?dateFrom=${date}&dateTo=${date}&limit=20&offset=0`,
  dashboardUpcomingMatches: `/admin/matches?limit=1&offset=0`,
  syncLogs: (limit: number, offset: number) =>
    `/admin/sync/logs?limit=${limit}&offset=${offset}`,
  syncSchedule: "/admin/sync/schedule",
  // The admin game plan (ghost entries included). Season-scoped variant: the
  // key carries no seasonId when no season is named, so the server prefetch
  // (which lets the API default to the active season) and the client's initial
  // render share one cache entry instead of racing to fetch the same list twice.
  matches: (seasonId?: number) =>
    seasonId === undefined
      ? "/admin/matches?includeGhosts=true"
      : `/admin/matches?includeGhosts=true&seasonId=${seasonId}`,
  matchDetail: (id: number) => `/admin/matches/${id}`,
  matchHistory: (id: number, limit?: number, offset?: number) =>
    `/admin/matches/${id}/history?limit=${limit ?? 50}&offset=${offset ?? 0}`,
  // Season-scoped variant, mirroring `matches`/`standings`: the bare path when
  // no season is named keeps the server prefetch and initial client render on
  // one shared cache entry.
  teams: (seasonId?: number) =>
    seasonId === undefined ? "/admin/teams" : `/admin/teams?seasonId=${seasonId}`,
  teamStaff: (entryId: number) => `/admin/teams/${entryId}/staff`,
  staffPeople: (search: string) => `/admin/staff-people?q=${search}`,
  refereesPaginated: (opts: {
    scope?: "own" | "all";
    search?: string;
    sort?: "name" | "workloadAsc" | "workloadDesc";
    limit?: number;
    offset?: number;
  } = {}) => {
    const qs = new URLSearchParams();
    qs.set("scope", opts.scope ?? "own");
    qs.set("sort", opts.sort ?? "name");
    qs.set("limit", String(opts.limit ?? 50));
    qs.set("offset", String(opts.offset ?? 0));
    if (opts.search) qs.set("search", opts.search);
    return `/admin/referees?${qs.toString()}`;
  },
  refereeCounts: "/admin/referees/counts",
  refereeGameLeagues: "/admin/referees/game-leagues",
  referee: (id: number) => `/admin/referees/${id}`,
  refereeEligibleGames: (refereeId: number) =>
    `/admin/referees/${refereeId}/eligible-open-games`,
  refereeRules: (refereeId: number) => `/admin/referees/${refereeId}/rules`,
  standings: (seasonId?: number) =>
    seasonId === undefined ? "/admin/standings" : `/admin/standings?seasonId=${seasonId}`,
  venues: "/admin/venues",
  venueHallTimes: (venueId: number) => `/admin/venues/${venueId}/hall-times`,
  settingsClub: "/admin/settings/club",
  settingsLeagues: "/admin/settings/leagues",
  users: "admin-users",
  boards: "/admin/boards",
  boardDetail: (id: number) => `/admin/boards/${id}`,
  boardTasks: (
    boardId: number,
    filters?: { assigneeId?: string; priority?: string; columnId?: number },
  ) => {
    const qs = new URLSearchParams();
    if (filters?.assigneeId) qs.set("assigneeId", filters.assigneeId);
    if (filters?.priority) qs.set("priority", filters.priority);
    if (filters?.columnId) qs.set("columnId", String(filters.columnId));
    const suffix = qs.toString();
    return suffix
      ? `/admin/boards/${boardId}/tasks?${suffix}`
      : `/admin/boards/${boardId}/tasks`;
  },
  taskDetail: (id: number) => `/admin/tasks/${id}`,
  hallOccupancy: (q: {
    dateFrom?: string;
    dateTo?: string;
    venueId?: number;
    coverage?: string;
  }) => {
    const qs = new URLSearchParams();
    if (q.dateFrom) qs.set("dateFrom", q.dateFrom);
    if (q.dateTo) qs.set("dateTo", q.dateTo);
    if (q.venueId !== undefined) qs.set("venueId", String(q.venueId));
    if (q.coverage) qs.set("coverage", q.coverage);
    const suffix = qs.toString();
    return suffix ? `/admin/hall-occupancy?${suffix}` : "/admin/hall-occupancy";
  },
  settingsBooking: "/admin/settings/booking",
  notifications: (limit?: number, offset?: number) =>
    `/admin/notifications?limit=${limit ?? 20}&offset=${offset ?? 0}`,
  domainEvents: (params?: string) =>
    `/admin/events${params ? `?${params}` : ""}`,
  domainEventsFailed: (page?: number, limit?: number) =>
    `/admin/events/failed?page=${page ?? 1}&limit=${limit ?? 20}`,
  watchRules: "/admin/watch-rules",
  channelConfigs: "/admin/channel-configs",
  channelConfigProviders: "/admin/channel-configs/providers",
  refereeGamesFiltered: (q: NormalizedRefereeGamesQuery) => {
    const qs = new URLSearchParams();
    qs.set("status", q.status);
    qs.set("limit", String(q.limit));
    qs.set("offset", String(q.offset));
    if (q.slotStatus) qs.set("slotStatus", q.slotStatus);
    if (q.gameType) qs.set("gameType", q.gameType);
    if (q.dateFrom) qs.set("dateFrom", q.dateFrom);
    if (q.dateTo) qs.set("dateTo", q.dateTo);
    if (q.league) qs.set("league", q.league);
    if (q.search) qs.set("search", q.search);
    if (q.assignedRefereeApiId != null)
      qs.set("assignedRefereeApiId", String(q.assignedRefereeApiId));
    return `/referee/games?${qs.toString()}`;
  },
  refereeSyncStatus: "/admin/sync/status?syncType=referee-games",
  refereeSyncLogs: (limit: number, offset: number) =>
    `/admin/sync/logs?limit=${limit}&offset=${offset}&syncType=referee-games`,
  refereeSyncSchedule: "/admin/sync/schedule?syncType=referee-games",
  refereeHistoryGames: (qs: string) =>
    `/admin/referee/history/games${qs ? `?${qs}` : ""}`,
  refereeHistoryGamesCsv: (qs: string) =>
    `/admin/referee/history/games.csv${qs ? `?${qs}` : ""}`,
  testPushRecent: "/admin/notifications/test-push/recent",
  refereeGameByApiMatch: (apiMatchId: number) =>
    `/referee/games/by-api-match/${apiMatchId}`,
  seasons: "/admin/seasons",
  seasonLeagues: (seasonId: number) => `/admin/seasons/${seasonId}/leagues`,
  chatbotUnanswered: (limit: number, offset: number) =>
    `/admin/assistant/unanswered?limit=${limit}&offset=${offset}`,
  knowledgeEntries: "/admin/assistant/knowledge",
  knowledgeAccess: (id: number) => `/admin/assistant/knowledge/${id}/access`,
} as const;
