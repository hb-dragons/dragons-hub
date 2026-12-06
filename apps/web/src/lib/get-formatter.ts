import { getFormatter as getIntlFormatter, getLocale } from "next-intl/server";
import { withGermanDates } from "./german-dates";

/**
 * Drop-in for next-intl's server `getFormatter()`. Import this one: it keeps
 * dates in German order when the UI is English (see `german-dates.ts`).
 */
export async function getFormatter(): Promise<Awaited<ReturnType<typeof getIntlFormatter>>> {
  const [format, locale] = await Promise.all([getIntlFormatter(), getLocale()]);
  return withGermanDates(format, locale);
}
