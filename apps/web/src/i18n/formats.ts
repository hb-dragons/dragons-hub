/**
 * Named date/time formats, shared by next-intl's request config and by
 * `lib/german-dates.ts`, which has to resolve the same names itself when it
 * renders a date for a non-German UI locale.
 */
export const formats = {
  dateTime: {
    matchDate: {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
    },
    short: {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    },
    syncTimestamp: {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    },
    dateOnly: {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    },
    matchTime: {
      hour: "2-digit",
      minute: "2-digit",
    },
    timeOnly: {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    },
    full: {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    },
  },
} as const satisfies { dateTime: Record<string, Intl.DateTimeFormatOptions> };
