import { describe, expect, it } from "vitest";

import { heroCoachLayout, heroTrainers, toSiteImage } from "./team-detail";
import type { SiteStaffMember } from "./team-staff";

function coach(overrides: Partial<SiteStaffMember> = {}): SiteStaffMember {
  return {
    id: 1,
    name: "Emily Gust",
    role: "trainer",
    licence: "C-Lizenz",
    photoUrl: "https://api.example/public/staff/1/photo?v=abc.webp",
    ...overrides,
  };
}

describe("heroTrainers", () => {
  it("shows a lone coach on their own", () => {
    expect(heroTrainers([coach()])).toEqual([
      {
        name: "Emily Gust",
        image: { url: "https://api.example/public/staff/1/photo?v=abc.webp", alt: "Emily Gust" },
        assistant: false,
      },
    ]);
  });

  it("shows two coaches in API order — Trainer before Co-Trainer", () => {
    const shown = heroTrainers([coach(), coach({ id: 2, name: "Ben Adler", role: "co_trainer" })]);
    expect(shown.map((trainer) => trainer.name)).toEqual(["Emily Gust", "Ben Adler"]);
  });

  it("marks a Co-Trainer as assistant, so the hero can label them Co-Coach", () => {
    const shown = heroTrainers([coach(), coach({ id: 2, name: "Ben Adler", role: "co_trainer" })]);
    expect(shown.map((trainer) => trainer.assistant)).toEqual([false, true]);
  });

  it("stops at two — the hero has one panel per coach beside the team photo", () => {
    const shown = heroTrainers([
      coach(),
      coach({ id: 2, name: "Ben Adler" }),
      coach({ id: 3, name: "Cara Diaz" }),
    ]);
    expect(shown.map((trainer) => trainer.name)).toEqual(["Emily Gust", "Ben Adler"]);
  });

  it("keeps a coach without a portrait, so the panel falls back to the banner", () => {
    expect(heroTrainers([coach({ photoUrl: null })])).toEqual([
      { name: "Emily Gust", image: null, assistant: false },
    ]);
  });

  it("is empty when the team has no staff", () => {
    expect(heroTrainers([])).toEqual([]);
    expect(heroTrainers(null)).toEqual([]);
    expect(heroTrainers(undefined)).toEqual([]);
  });
});

describe("heroCoachLayout", () => {
  it("stacks two coaches in one column, whatever the team photo's format", () => {
    expect(heroCoachLayout(true, 2)).toBe("stack");
    expect(heroCoachLayout(false, 2)).toBe("stack");
  });

  it("gives a lone coach the tall column beside a portrait team photo", () => {
    expect(heroCoachLayout(true, 1)).toBe("column");
  });

  it("keeps the legacy narrow panel for a lone coach beside a landscape photo", () => {
    expect(heroCoachLayout(false, 1)).toBe("panel");
  });

  it("treats a team without a coach like one coach: the fallback panel takes the slot", () => {
    expect(heroCoachLayout(true, 0)).toBe("column");
    expect(heroCoachLayout(false, 0)).toBe("panel");
  });
});

describe("toSiteImage", () => {
  it("resolves a relative CMS media URL against the CMS base", () => {
    expect(
      toSiteImage(
        { url: "/api/media/file/team.webp", blurhash: "h", alt: "Damen 1" },
        "http://localhost:3013",
      ),
    ).toEqual({
      url: "http://localhost:3013/api/media/file/team.webp",
      blurhash: "h",
      alt: "Damen 1",
    });
  });

  it("passes absolute URLs through untouched", () => {
    expect(toSiteImage({ url: "https://cdn.example/x.webp" }, "http://cms")).toEqual({
      url: "https://cdn.example/x.webp",
      blurhash: undefined,
      alt: undefined,
    });
  });

  it("returns null without a media doc or URL", () => {
    expect(toSiteImage(null, "http://cms")).toBeNull();
    expect(toSiteImage(undefined, "http://cms")).toBeNull();
    expect(toSiteImage({ url: null }, "http://cms")).toBeNull();
  });
});
