import {
  pgTable,
  serial,
  text,
  integer,
  real,
  boolean,
  timestamp,
  index,
} from "drizzle-orm/pg-core";

export const liveScoreboards = pgTable("live_scoreboards", {
  deviceId: text("device_id").primaryKey(),
  scoreHome: integer("score_home").notNull().default(0),
  scoreGuest: integer("score_guest").notNull().default(0),
  foulsHome: integer("fouls_home").notNull().default(0),
  foulsGuest: integer("fouls_guest").notNull().default(0),
  timeoutsHome: integer("timeouts_home").notNull().default(0),
  timeoutsGuest: integer("timeouts_guest").notNull().default(0),
  period: integer("period").notNull().default(0),
  clockText: text("clock_text").notNull().default(""),
  clockSeconds: integer("clock_seconds"),
  clockRunning: boolean("clock_running").notNull().default(false),
  // Fractional under 5 s (e.g. 4.7), so it must be a float, not int4 — an
  // int4 column rejects "4.7" and throws the whole ingest. See ingest.ts.
  shotClock: real("shot_clock"),
  shotClockText: text("shot_clock_text").notNull().default(""),
  shotClockRunning: boolean("shot_clock_running").notNull().default(false),
  // When a frame last carried a shot value. The panel sends one about once a
  // second while the shot-clock display is on and none while it is off, so the
  // ingest blanks the carried value once this is too old. See ingest.ts.
  shotClockSeenAt: timestamp("shot_clock_seen_at", { withTimezone: true }),
  timeoutActive: boolean("timeout_active").notNull().default(false),
  timeoutDuration: text("timeout_duration").notNull().default(""),
  panelName: text("panel_name"),
  lastFrameAt: timestamp("last_frame_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const scoreboardSnapshots = pgTable(
  "scoreboard_snapshots",
  {
    id: serial("id").primaryKey(),
    deviceId: text("device_id").notNull(),
    scoreHome: integer("score_home").notNull(),
    scoreGuest: integer("score_guest").notNull(),
    foulsHome: integer("fouls_home").notNull(),
    foulsGuest: integer("fouls_guest").notNull(),
    timeoutsHome: integer("timeouts_home").notNull(),
    timeoutsGuest: integer("timeouts_guest").notNull(),
    period: integer("period").notNull(),
    clockText: text("clock_text").notNull(),
    clockSeconds: integer("clock_seconds"),
    clockRunning: boolean("clock_running").notNull(),
    // Fractional under 5 s (e.g. 4.7) — must be a float, not int4. See ingest.ts.
    shotClock: real("shot_clock"),
    shotClockText: text("shot_clock_text").notNull().default(""),
    shotClockRunning: boolean("shot_clock_running").notNull().default(false),
    timeoutActive: boolean("timeout_active").notNull(),
    timeoutDuration: text("timeout_duration").notNull(),
    rawHex: text("raw_hex"),
    capturedAt: timestamp("captured_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    deviceCapturedIdx: index("scoreboard_snapshots_device_captured_idx").on(
      table.deviceId,
      table.capturedAt,
    ),
  }),
);

export type LiveScoreboard = typeof liveScoreboards.$inferSelect;
export type NewLiveScoreboard = typeof liveScoreboards.$inferInsert;
export type ScoreboardSnapshot = typeof scoreboardSnapshots.$inferSelect;
export type NewScoreboardSnapshot = typeof scoreboardSnapshots.$inferInsert;
