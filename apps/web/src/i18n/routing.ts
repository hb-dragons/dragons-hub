import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["de", "en"],
  defaultLocale: "de",
  localePrefix: "as-needed",
  // German unless the URL says otherwise. With detection on, the middleware
  // read `Accept-Language` (and the NEXT_LOCALE cookie) and redirected every
  // English-configured browser from `/admin` to `/en/admin`. The locale is now
  // decided by the path alone; English is one click away in the switcher.
  localeDetection: false,
  localeCookie: false,
});
