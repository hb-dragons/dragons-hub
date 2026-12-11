// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import type { KnowledgeAccess, KnowledgeEntry } from "@dragons/shared";

const swr = vi.hoisted(() => ({ data: new Map<string, unknown>() }));

vi.mock("swr", () => ({
  default: (key: string) => ({ data: swr.data.get(key) }),
}));
vi.mock("next-intl", () => ({
  useTranslations: () => (k: string) => k,
}));
vi.mock("@/lib/use-formatter", () => ({
  useFormatter: () => ({ dateTime: (d: Date) => `at:${d.toISOString()}` }),
}));
vi.mock("@/lib/api", () => ({ api: { assistant: { knowledgeAccess: vi.fn() } } }));

import { KnowledgeAccessDialog } from "./knowledge-access-dialog";

const KEY = "/admin/assistant/knowledge/9/access";
const ENTRY = { id: 9, title: "Schrank-PIN" } as KnowledgeEntry;

describe("KnowledgeAccessDialog", () => {
  beforeEach(() => swr.data.clear());
  afterEach(cleanup);

  it("lists each read with the reader, the time and whether it was granted", () => {
    const reads: KnowledgeAccess[] = [
      { userId: "u-mia", userName: null, granted: false, createdAt: "2026-12-11T10:00:00.000Z" },
      { userId: "u-kim", userName: "Kim Coach", granted: true, createdAt: "2026-12-10T09:00:00.000Z" },
    ];
    swr.data.set(KEY, reads);
    render(<KnowledgeAccessDialog entry={ENTRY} onOpenChange={vi.fn()} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("u-mia");
    expect(rows[0]).toHaveTextContent("assistantAdmin.knowledge.refused");
    expect(rows[0]).toHaveTextContent("at:2026-12-11T10:00:00.000Z");
    expect(rows[1]).toHaveTextContent("Kim Coach");
    expect(rows[1]).toHaveTextContent("assistantAdmin.knowledge.granted");
  });

  it("says so when nobody has asked yet, and nothing while loading", () => {
    render(<KnowledgeAccessDialog entry={ENTRY} onOpenChange={vi.fn()} />);
    expect(screen.queryByText("assistantAdmin.knowledge.accessEmpty")).not.toBeInTheDocument();
    cleanup();

    swr.data.set(KEY, []);
    render(<KnowledgeAccessDialog entry={ENTRY} onOpenChange={vi.fn()} />);
    expect(screen.getByText("assistantAdmin.knowledge.accessEmpty")).toBeInTheDocument();
  });
});
