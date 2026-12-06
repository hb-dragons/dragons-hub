import type { createFormatter } from "next-intl";
import { CLUB_TIME_ZONE } from "@dragons/shared";
import { formats } from "@/i18n/formats";

/**
 * Dates and times are written the German way in every UI language:
 * `06.12.2026`, `Sa., 06.12.26`, `18:30`. The club, its halls and the
 * federation's schedule are all German, so an English UI that switched to
 * `12/06/2026` and `6:30 PM` made the same fixture read as a different day.
 *
 * Only the *order and punctuation* are pinned. Weekday and month names stay in
 * the UI language (`Sat, 06.12.26`), the same split `formatKickoffCompact` in
 * `@dragons/shared` already makes.
 */
const FORMAT_LOCALE = "de-DE";

/** Parts that are words, not digits — these follow the UI language. */
const NAMED_PARTS = new Set<Intl.DateTimeFormatPartTypes>([
  "weekday",
  "month",
  "dayPeriod",
]);

type Formatter = ReturnType<typeof createFormatter>;
type NamedFormat = keyof typeof formats.dateTime;

const cache = new Map<string, Intl.DateTimeFormat>();

function intl(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let fmt = cache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, options);
    cache.set(key, fmt);
  }
  return fmt;
}

function isGerman(locale: string): boolean {
  return locale.toLowerCase().startsWith("de");
}

/**
 * Formats an instant in German date order with names in `locale`.
 *
 * @param locale  the UI locale (`"de"`, `"en"`)
 * @param format  a named format from `i18n/formats.ts` or raw Intl options
 */
export function formatGermanDateTime(
  locale: string,
  value: Date | number,
  format?: NamedFormat | Intl.DateTimeFormatOptions,
  overrides?: Intl.DateTimeFormatOptions,
): string {
  const base = typeof format === "string" ? formats.dateTime[format] : format;
  const options: Intl.DateTimeFormatOptions = {
    timeZone: CLUB_TIME_ZONE,
    ...base,
    ...overrides,
  };
  const german = intl(FORMAT_LOCALE, options);
  if (isGerman(locale)) return german.format(value);

  const named = intl(locale, options).formatToParts(value);
  return german
    .formatToParts(value)
    .map((part) => {
      // A numeric month ("12") is layout, not a name — leave it German.
      if (!NAMED_PARTS.has(part.type) || /^\d+$/.test(part.value)) return part.value;
      return named.find((p) => p.type === part.type)?.value ?? part.value;
    })
    .join("");
}

/**
 * Wraps a next-intl formatter so `dateTime` renders German date order in every
 * locale. A German UI keeps next-intl's own formatter untouched.
 */
export function withGermanDates<F extends Pick<Formatter, "dateTime">>(
  format: F,
  locale: string,
): F {
  if (isGerman(locale)) return format;
  const dateTime = ((value, formatOrOptions, overrides) =>
    formatGermanDateTime(
      locale,
      value,
      formatOrOptions as NamedFormat | Intl.DateTimeFormatOptions | undefined,
      overrides,
    )) as Formatter["dateTime"];
  return { ...format, dateTime };
}
