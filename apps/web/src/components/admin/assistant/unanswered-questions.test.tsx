// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { ChatbotUnansweredList } from "@dragons/shared";

const swr = vi.hoisted(() => ({
  pages: new Map<string, ChatbotUnansweredList | undefined>(),
  keys: [] as string[],
}));

vi.mock("swr", () => ({
  default: (key: string) => {
    swr.keys.push(key);
    return { data: swr.pages.get(key) };
  },
}));
vi.mock("next-intl", () => ({
  useTranslations: () => (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
vi.mock("@/lib/use-formatter", () => ({
  useFormatter: () => ({ dateTime: (d: Date) => `at:${d.toISOString()}` }),
}));
vi.mock("@/lib/api", () => ({ api: { assistant: { unanswered: vi.fn() } } }));

import { UnansweredQuestions } from "./unanswered-questions";

const key = (offset: number) => `/admin/assistant/unanswered?limit=50&offset=${offset}`;

function item(id: number, question: string, toolNames: string[] = []) {
  return { id, question, toolNames, locale: "de", createdAt: "2026-12-11T18:30:00.000Z" };
}

describe("UnansweredQuestions", () => {
  beforeEach(() => {
    swr.pages.clear();
    swr.keys.length = 0;
  });
  afterEach(cleanup);

  it("shows the empty state when there is nothing in the backlog", () => {
    swr.pages.set(key(0), { items: [], total: 0 });
    render(<UnansweredQuestions />);
    expect(screen.getByText("empty")).toBeInTheDocument();
    expect(screen.queryByText("next")).not.toBeInTheDocument();
  });

  it("renders the question, when it was asked and which tools ran", () => {
    swr.pages.set(key(0), {
      items: [item(1, "Wer hat den Hallenschlüssel?", ["list_matches", "get_dashboard"]), item(2, "PIN?")],
      total: 2,
    });
    render(<UnansweredQuestions />);

    expect(screen.getByText("Wer hat den Hallenschlüssel?")).toBeInTheDocument();
    expect(screen.getAllByText("at:2026-12-11T18:30:00.000Z")).toHaveLength(2);
    expect(screen.getByText("list_matches")).toBeInTheDocument();
    expect(screen.getByText("get_dashboard")).toBeInTheDocument();
    expect(screen.getByText("noTools")).toBeInTheDocument();
    expect(screen.getByText('range:{"from":1,"to":2,"total":2}')).toBeInTheDocument();
    // One page only: no paging controls.
    expect(screen.queryByText("next")).not.toBeInTheDocument();
  });

  it("pages forward and back in steps of 50", () => {
    const page = (start: number) =>
      Array.from({ length: 50 }, (_, i) => item(start + i, `Frage ${start + i}`));
    swr.pages.set(key(0), { items: page(0), total: 120 });
    swr.pages.set(key(50), { items: page(50), total: 120 });
    render(<UnansweredQuestions />);

    expect(screen.getByText("previous")).toBeDisabled();
    fireEvent.click(screen.getByText("next"));
    expect(swr.keys.at(-1)).toBe(key(50));
    expect(screen.getByText("Frage 50")).toBeInTheDocument();
    expect(screen.getByText('range:{"from":51,"to":100,"total":120}')).toBeInTheDocument();

    fireEvent.click(screen.getByText("previous"));
    expect(swr.keys.at(-1)).toBe(key(0));
  });

  it("disables next on the last page", () => {
    swr.pages.set(key(0), { items: Array.from({ length: 50 }, (_, i) => item(i, `q${i}`)), total: 60 });
    swr.pages.set(key(50), { items: Array.from({ length: 10 }, (_, i) => item(50 + i, `r${i}`)), total: 60 });
    render(<UnansweredQuestions />);
    fireEvent.click(screen.getByText("next"));
    expect(screen.getByText("next")).toBeDisabled();
  });

  it("shows the empty state while nothing has loaded", () => {
    render(<UnansweredQuestions />);
    expect(screen.getByText("empty")).toBeInTheDocument();
  });
});
