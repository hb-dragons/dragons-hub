import { useMemo } from "react";
import { useFormatter as useIntlFormatter, useLocale } from "next-intl";
import { withGermanDates } from "./german-dates";

/**
 * Drop-in for next-intl's `useFormatter()`. Import this one: it keeps dates in
 * German order when the UI is English (see `german-dates.ts`).
 */
export function useFormatter(): ReturnType<typeof useIntlFormatter> {
  const format = useIntlFormatter();
  const locale = useLocale();
  return useMemo(() => withGermanDates(format, locale), [format, locale]);
}
