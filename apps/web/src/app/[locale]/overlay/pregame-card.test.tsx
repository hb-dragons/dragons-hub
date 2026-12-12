// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render as rtlRender, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { BroadcastMatch } from "@dragons/shared";
import { PregameCard } from "./pregame-card";
import messages from "@/messages/de.json";

function render(ui: React.ReactNode) {
  return rtlRender(
    <NextIntlClientProvider locale="de" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const match: BroadcastMatch = {
  id: 277,
  kickoffDate: "2026-12-12",
  kickoffTime: "12:30:00",
  league: { id: 4, name: "Regionsliga Damen" },
  home: {
    name: "Hanover Basketball Dragons 3",
    abbr: "DRA",
    color: "#1e90ff",
    clubId: 4121,
    isOwnClub: true,
  },
  guest: {
    name: "VfL Stadthagen",
    abbr: "VFL",
    color: "#dc2626",
    clubId: 4870,
    isOwnClub: false,
  },
};

afterEach(cleanup);

describe("PregameCard", () => {
  it("shows our own team as Dragons and the opponent by its full name", () => {
    render(<PregameCard match={match} />);
    expect(screen.getByText("Dragons")).toBeTruthy();
    expect(screen.queryByText("Hanover Basketball Dragons 3")).toBeNull();
    expect(screen.getByText("VfL Stadthagen")).toBeTruthy();
  });

  it("shows our own team as Dragons when it is the guest", () => {
    render(
      <PregameCard
        match={{
          ...match,
          home: { ...match.guest },
          guest: { ...match.home },
        }}
      />,
    );
    expect(screen.getByText("Dragons")).toBeTruthy();
    expect(screen.getByText("VfL Stadthagen")).toBeTruthy();
  });

  it("shows both abbreviations, as the score bug does", () => {
    render(<PregameCard match={match} />);
    expect(screen.getByText("DRA")).toBeTruthy();
    expect(screen.getByText("VFL")).toBeTruthy();
  });

  it("shows the tip-off time, the German date and the league", () => {
    render(<PregameCard match={match} />);
    expect(screen.getByText("12:30")).toBeTruthy();
    expect(screen.getByText("Tip-Off")).toBeTruthy();
    expect(screen.getByText(/12\. Dez\./)).toBeTruthy();
    expect(screen.getByText("Regionsliga Damen")).toBeTruthy();
  });

  it("sits in the score bug's box: same zoom, strip height and crest cells", () => {
    const { container } = render(<PregameCard match={match} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.zoom).toBe("2");
    expect(container.querySelector(".h-20.rounded-md.bg-surface-low")).toBeTruthy();
    // LogoCap is the score bug's own component, crest outline included.
    const crests = [...container.querySelectorAll("img")];
    expect(crests).toHaveLength(2);
    for (const img of crests) expect(img.className).toContain("max-h-13");
  });

  it("renders without a league", () => {
    render(<PregameCard match={{ ...match, league: null }} />);
    expect(screen.queryByText("Regionsliga Damen")).toBeNull();
    expect(screen.getByText("12:30")).toBeTruthy();
  });

  it("loads each crest by club id", () => {
    const { container } = render(<PregameCard match={match} />);
    const srcs = [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    expect(srcs[0]).toMatch(/\/public\/assets\/clubs\/4121\.webp$/);
    expect(srcs[1]).toMatch(/\/public\/assets\/clubs\/4870\.webp$/);
  });
});
