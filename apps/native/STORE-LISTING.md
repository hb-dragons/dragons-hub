# Store listing and review notes

Everything App Store Connect and Google Play ask for in text form, kept in
the repo so the next submission does not start from memory. The copy and
screenshot sections are filled by #245; the review notes below ship with
the first submission (#250).

## Review notes (paste into "Notes" in App Store Connect / Play)

Text submitted with iOS 1.0 on 2026-12-06:

```
Accounts are created by club administrators; there is no sign-up and no
in-app password reset. Without sign-in, fans see the public schedule,
standings and teams.

The demo account is a coach account with read-only access. Signed in, it
additionally shows Today ("Heute"), the task boards and the "KI-Assistent",
a members-only Q&A over club data powered by Google Gemini (a first-use
notice explains this in-app). Boards can be opened and read; creating or
editing boards is reserved for other roles, so the "new board" button
returns an error for this account. Accounts with referee-assignment duties
see an Officiating tab in place of Standings; the demo account does not
have this role because it would allow changes to live referee assignments.

Face ID lock is optional and off by default.

Account deletion: Profile → "Konto löschen". The screen explains which
club records remain; confirming sends the request to the club's server,
which notifies the club's data protection inbox. Profile then shows the
request date and the club closes the account
(https://hbdragons.de/konto-loeschen/). Please do not confirm the request
on the demo account, otherwise it may be closed during review.

Universal links are claimed for https://app.hbdragons.de. Push
notifications are operational only (schedule changes, referee
assignments, task reminders) and are explained before the system prompt.
```

Demo account (production API): `review@hbdragons.de`, role `coach`. One
account, not one per role: `coach` is read-only, while `admin` and
`refereeAdmin` could change live referee assignments. The password is not
kept in the repo. Do not change its role or password, and keep at least
one board visible to it, while a submission is in review.

## Privacy label (App Store Connect) / Data safety (Play)

Both forms must match each other,
`ios.privacyManifests.NSPrivacyCollectedDataTypes` in `app.json` and § 11
of the Datenschutzerklärung. Label published in App Store Connect on
2026-12-06; purpose is **App Functionality** for every type and nothing is
used for tracking:

| Data type | Linked to the user |
|---|---|
| Contact Info → Name, Email Address, Phone Number | yes |
| Identifiers → User ID, Device ID (push token) | yes |
| User Content → Other User Content (board tasks) | yes |
| Diagnostics → Crash Data, Other Diagnostic Data | no |

Diagnostics go to the club's GlitchTip project; the SDK runs with
`sendDefaultPii: false`, so no name, mail address or account id is
attached. Everything else goes to the club's own backend. Assistant
prompts are not declared: they are answered in real time and not stored
on the club's server (Datenschutzerklärung § 11.6).

## Listing copy

Draft 2026-10-25 (#245), for the club to review before submission. Limits
are App Store Connect's (name 30, subtitle 30, promotional text 170,
keywords 100 bytes, description 4000) and Play's (title 30, short
description 80, full description 4000). Recount after
editing.

### Shared fields

| Field | Value |
|---|---|
| Name / Play title | HB Dragons |
| Category | Sports (Play: Sport) |
| Copyright | 2026 Hanover Basketball Dragons e.V. |
| Support URL | https://hbdragons.de/impressum |
| Privacy policy URL | https://hbdragons.de/datenschutz |
| Marketing URL | https://hbdragons.de |
| Account deletion URL (Play) | https://hbdragons.de/konto-loeschen/ |
| Contact mail | app@hbdragons.de |

### Deutsch (primary)

**Untertitel (App Store):** Spielplan, Tabellen, Teams

**Werbetext (App Store):**
Alle Spiele, Ergebnisse und Tabellen der Hanover Basketball Dragons an
einem Ort – mit Mitteilungen, wenn sich ein Spiel verschiebt.

**Kurzbeschreibung (Play):**
Spielplan, Ergebnisse und Tabellen der Hanover Basketball Dragons.

**Schlüsselwörter (App Store):**
Basketball,Hannover,Spielplan,Tabelle,Ergebnisse,Verein,Schiedsrichter,Jugend,Liga,DBB

**Beschreibung:**

Die offizielle App der Hanover Basketball Dragons e.V.

Für Fans, Eltern und Spieler:innen – ohne Anmeldung:
• Spielplan aller Dragons-Teams mit Halle, Datum und Uhrzeit
• Ergebnisse, sobald der Verband sie meldet
• Tabellen aller Ligen, in denen unsere Teams spielen
• Teamseiten und der direkte Vergleich mit dem nächsten gegnerischen Team

Für Mitglieder mit Vereinskonto:
• „Heute“: die Spiele und Aufgaben des Tages auf einen Blick
• Schiri-Einsätze ansehen, übernehmen und abgeben
• Aufgaben-Boards für Vorstand und Trainer:innen
• KI-Assistent für Fragen zu Spielplan und Verein (nur für Mitglieder,
  beantwortet von Google Gemini – die App weist beim ersten Öffnen darauf
  hin)
• Mitteilungen bei Spielverlegungen, neuen Einsätzen und fälligen
  Aufgaben
• Optional mit Face ID entsperren

Die Spieldaten stammen aus dem Spielbetrieb des Deutschen
Basketball-Bunds. Vereinskonten werden vom Verein vergeben; eine
Registrierung in der App gibt es nicht.

Fragen und Feedback: app@hbdragons.de

### English

**Subtitle (App Store):** Schedule, standings, teams

**Promotional text (App Store):**
Every game, result and league table of the Hanover Basketball Dragons in
one place, with a notification when a game is moved.

**Short description (Play):**
Schedule, results and standings of the Hanover Basketball Dragons.

**Keywords (App Store):**
basketball,Hanover,Hannover,schedule,standings,results,club,referee,youth,league

**Description:**

The official app of Hanover Basketball Dragons e.V.

For fans, parents and players, no sign-in needed:
• Schedule for every Dragons team with venue, date and tip-off time
• Results as soon as the federation reports them
• Standings for every league our teams play in
• Team pages and head-to-head records against the next opponent

For members with a club account:
• "Today": the day's games and tasks at a glance
• View, take on and hand back referee assignments
• Task boards for the board and coaches
• AI assistant for questions about the schedule and the club (members
  only, answered by Google Gemini; the app says so on first use)
• Notifications for rescheduled games, new assignments and due tasks
• Optional Face ID unlock

Game data comes from the German Basketball Federation (DBB). Club
accounts are issued by the club; there is no sign-up in the app.

Questions and feedback: app@hbdragons.de
