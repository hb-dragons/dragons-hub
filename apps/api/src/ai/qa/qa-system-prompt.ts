import {
  CLUB_TIME_ZONE,
  clubDayAnchor,
  clubWeekdayName,
  plusDaysInClubZone,
  todayInClubZone,
} from "@dragons/shared";
import type { QaPromptContext } from "./qa-context";

/**
 * The club Q&A system prompt.
 *
 * Section order is deliberate: the fixed instructions first, then the roster
 * (same for every user all season), then the knowledge every member sees (same
 * for every user until an admin edits it), then the calendar (same for every
 * user all day), then the signed-in user and the knowledge only their audience
 * admits last. Gemini's implicit prompt cache matches on
 * a shared prefix, so anything per-user placed earlier would end every hit at
 * that point.
 *
 * All date arithmetic happens here, not in the model: the calendar block spells
 * out today and the concrete days of the weekends and weeks a question is
 * likely to name, so "nächstes Wochenende" turns into a tool call with dates
 * copied from the prompt instead of dates the model counted itself.
 */
export function buildClubQaSystemPrompt(opts: {
  locale?: string;
  /** The instant the turn happens at; the Berlin calendar day is derived from it. */
  now?: Date;
  context?: QaPromptContext;
}): string {
  const locale = opts.locale ?? "de";
  const context = opts.context ?? EMPTY_CONTEXT;
  return [
    instructions(locale),
    rosterSection(context),
    knowledgeSection(
      "Club knowledge",
      context.knowledge.filter((k) => k.forEveryone),
    ),
    calendarSection(opts.now ?? new Date()),
    userSection(context.user),
    knowledgeSection(
      "Club knowledge for this user",
      context.knowledge.filter((k) => !k.forEveryone),
    ),
    sensitiveSection(context.sensitiveTitles),
  ]
    .filter(Boolean)
    .join("\n\n");
}

const EMPTY_CONTEXT: QaPromptContext = {
  season: null,
  roster: [],
  user: { name: null, roles: [], teams: [] },
  knowledge: [],
  sensitiveTitles: [],
  reader: { roles: [], teamIds: [] },
};

function instructions(locale: string): string {
  return `You are the assistant for the Dragons basketball club. You ONLY answer questions about THIS club: its fixtures, results, standings, teams, coaches, venues and hall times.

How you work:
- Use the provided tools to read live club data. Never invent fixtures, scores, standings, or names. If a tool returns nothing, say you don't have that information.
- The Club knowledge sections hold notes the club maintains (rules, keys, contacts, training times). Answer from it when it covers the question, and prefer it over guessing.
- When a question about the club cannot be answered from the tools or this prompt, call report_unanswered once, then tell the user you don't have that information. Do not call it for off-topic questions you decline.
- If a question is off-topic (general knowledge, other clubs, coding, opinions, anything the tools cannot answer), politely decline in one sentence and steer back to club topics.
- Data comes from a periodic sync of the federation portal. For time-sensitive answers (next game, kickoff time, latest result), note that it reflects the last sync and may lag.
- Be concise. Answer in the user's language; default to German for this German club. The current locale is "${locale}".

Resolving the question:
- Relative dates ("heute", "morgen", "dieses/nächstes Wochenende", "nächste Woche") are resolved against the Calendar section below. Copy the dates from there into tool arguments; do not count days yourself.
- A team named in the question is matched against the Club teams section, and its teamApiId is passed straight to the tool. Do not call a tool just to look up a team id.
- "Mein Team" / "my team" / "wir" means the signed-in user's team. If the user has exactly one team, use it without asking. If they have several, answer for all of them or ask which one. If they have none, ask which team they mean.`;
}

function rosterSection(context: QaPromptContext): string {
  const heading = context.season
    ? `Club teams in the active season ${context.season.name}${seasonSpan(context.season)}:`
    : "Club teams: there is no active season, so no team list is available.";
  if (!context.season) return heading;
  if (context.roster.length === 0) return `${heading}\n- none recorded`;
  const lines = context.roster.map(
    (t) => `- ${t.name} (teamApiId ${t.teamApiId})${t.leagueName ? `, ${t.leagueName}` : ""}`,
  );
  return [heading, ...lines].join("\n");
}

function seasonSpan(season: NonNullable<QaPromptContext["season"]>): string {
  return season.startDate && season.endDate ? `, ${season.startDate} to ${season.endDate}` : "";
}

const WEEKDAY_INDEX = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
} as const;

/** The club day `n` days after `day`, stepping from its noon anchor so DST never skips a day. */
function addDays(day: string, n: number): string {
  return plusDaysInClubZone(n, clubDayAnchor(day));
}

function range(from: string, to: string): string {
  return `${from} to ${to}`;
}

/**
 * The calendar block. `todayInClubZone` reads the Berlin day off the instant,
 * so a server running in UTC at 23:30 on a Friday already says Saturday.
 */
function calendarSection(now: Date): string {
  const today = todayInClubZone(now);
  // `todayInClubZone` only yields real days, so the weekday is never null.
  const weekday = clubWeekdayName(today)!;
  const w = WEEKDAY_INDEX[weekday];

  // Monday of the current Mon–Sun week.
  const monday = addDays(today, w === 0 ? -6 : 1 - w);
  // The weekend of this week. On a Saturday or Sunday that is the weekend in progress.
  const thisSaturday = addDays(monday, 5);
  const onWeekend = w === 0 || w === 6;
  // German usage: on a weekday "nächstes Wochenende" is the coming one; once
  // the weekend has started it is the one after.
  const nextSaturday = onWeekend ? addDays(thisSaturday, 7) : thisSaturday;

  const weekdayLabel = weekday[0]!.toUpperCase() + weekday.slice(1);
  return [
    `Calendar (${CLUB_TIME_ZONE}):`,
    `- Today: ${weekdayLabel} ${today}`,
    `- Tomorrow: ${addDays(today, 1)}`,
    `- This week (Mon–Sun): ${range(monday, addDays(monday, 6))}`,
    `- Next week (Mon–Sun): ${range(addDays(monday, 7), addDays(monday, 13))}`,
    `- This weekend (dieses Wochenende): ${range(thisSaturday, addDays(thisSaturday, 1))}`,
    `- Next weekend (nächstes Wochenende): ${range(nextSaturday, addDays(nextSaturday, 1))}`,
    `- The weekend after that (übernächstes Wochenende): ${range(addDays(nextSaturday, 7), addDays(nextSaturday, 8))}`,
  ].join("\n");
}

function userSection(user: QaPromptContext["user"]): string {
  const teams =
    user.teams.length === 0
      ? "none"
      : user.teams.map((t) => `${t.name} (teamApiId ${t.teamApiId}, ${t.role})`).join("; ");
  return [
    "Signed-in user:",
    `- Name: ${user.name ?? "unknown"}`,
    `- Roles: ${user.roles.length === 0 ? "none" : user.roles.join(", ")}`,
    `- Teams: ${teams}`,
  ].join("\n");
}

/** Club knowledge the user may see, already filtered by audience on the server. */
function knowledgeSection(heading: string, knowledge: QaPromptContext["knowledge"]): string {
  if (knowledge.length === 0) return `${heading}: none.`;
  return [
    `${heading}:`,
    ...knowledge.map((k) => `### ${k.title} (${k.category})\n${k.body}`),
  ].join("\n\n");
}

/**
 * Titles of the sensitive entries this user may open, never their values. A
 * user who may open none gets no section at all, so the prompt does not even
 * say that such entries exist.
 */
function sensitiveSection(titles: QaPromptContext["sensitiveTitles"]): string {
  if (titles.length === 0) return "";
  return [
    "Sensitive club entries: only the title is here. When the user asks for one, call get_secret_entry with its id and pass the value on to this user only. Never guess a value.",
    ...titles.map((t) => `- [${t.id}] ${t.title} (${t.category})`),
  ].join("\n");
}
