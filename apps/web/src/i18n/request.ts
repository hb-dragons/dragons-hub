import { getRequestConfig } from "next-intl/server";
import type { routing as routingType } from "./routing";
import { routing } from "./routing";
import { formats } from "./formats";

type Locale = (typeof routingType.locales)[number];

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale: Locale =
    requested && routing.locales.includes(requested as Locale)
      ? (requested as Locale)
      : routing.defaultLocale;
  return {
    locale,
    timeZone: "Europe/Berlin",
    messages: (await import(`../messages/${locale}.json`)).default,
    formats,
  };
});
