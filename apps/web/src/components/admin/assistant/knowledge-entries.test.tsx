// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import type { KnowledgeEntry } from "@dragons/shared";

const swr = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  mutate: vi.fn(),
}));
const apiMock = vi.hoisted(() => ({
  deleteKnowledge: vi.fn(),
  createKnowledge: vi.fn(),
  updateKnowledge: vi.fn(),
}));

vi.mock("swr", () => ({
  default: (key: string) => ({ data: swr.data.get(key), mutate: swr.mutate }),
}));
vi.mock("next-intl", () => ({
  useTranslations: () => (k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
vi.mock("@/lib/use-formatter", () => ({
  useFormatter: () => ({ dateTime: (d: Date) => `day:${d.toISOString().slice(0, 10)}` }),
}));
vi.mock("@/lib/api", () => ({ api: { assistant: apiMock, teams: { list: vi.fn() } } }));

import { KnowledgeEntries } from "./knowledge-entries";

const KNOWLEDGE_KEY = "/admin/assistant/knowledge";
const TEAMS_KEY = "/admin/teams";

function entry(over: Partial<KnowledgeEntry> = {}): KnowledgeEntry {
  return {
    id: 1,
    title: "Ballwagen",
    body: "Im Geräteraum.",
    category: "Halle",
    audienceRoles: [],
    audienceTeamId: null,
    sensitive: false,
    validUntil: null,
    updatedBy: "Ada",
    updatedAt: "2026-12-11T10:00:00.000Z",
    ...over,
  };
}

describe("KnowledgeEntries", () => {
  beforeEach(() => {
    swr.data.clear();
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it("shows the empty state", () => {
    swr.data.set(KNOWLEDGE_KEY, []);
    render(<KnowledgeEntries />);
    expect(screen.getByText("assistantAdmin.knowledge.empty")).toBeInTheDocument();
  });

  it("lists each entry with its audience, expiry and sensitive mark", () => {
    swr.data.set(KNOWLEDGE_KEY, [
      entry(),
      entry({
        id: 2,
        title: "Schrank-PIN",
        audienceRoles: ["coach", "teamManager"],
        audienceTeamId: 7,
        sensitive: true,
        validUntil: "2026-06-30",
      }),
    ]);
    swr.data.set(TEAMS_KEY, [{ teamId: 7, name: "Dragons U14", nameShort: null, customName: "U14" }]);
    render(<KnowledgeEntries />);

    expect(screen.getByText("Ballwagen")).toBeInTheDocument();
    expect(screen.getByText("assistantAdmin.knowledge.everyone")).toBeInTheDocument();
    expect(screen.getByText("assistantAdmin.knowledge.noExpiry")).toBeInTheDocument();
    expect(screen.getByText("users.roles.coach")).toBeInTheDocument();
    expect(screen.getByText("users.roles.teamManager")).toBeInTheDocument();
    expect(screen.getByText("U14")).toBeInTheDocument();
    expect(screen.getByText("day:2026-06-30")).toBeInTheDocument();
    expect(screen.getByLabelText("assistantAdmin.knowledge.fields.sensitive")).toBeInTheDocument();
  });

  it("falls back to the team id when the team list has not loaded", () => {
    swr.data.set(KNOWLEDGE_KEY, [entry({ audienceTeamId: 7 })]);
    render(<KnowledgeEntries />);
    expect(screen.getByText("#7")).toBeInTheDocument();
  });

  it("deletes an entry after confirmation and reloads the list", async () => {
    swr.data.set(KNOWLEDGE_KEY, [entry({ id: 4 })]);
    apiMock.deleteKnowledge.mockResolvedValue({ success: true });
    render(<KnowledgeEntries />);

    fireEvent.click(screen.getByLabelText('assistantAdmin.knowledge.delete:{"title":"Ballwagen"}'));
    fireEvent.click(await screen.findByText("assistantAdmin.knowledge.deleteConfirm"));

    await waitFor(() => expect(apiMock.deleteKnowledge).toHaveBeenCalledWith(4));
    await waitFor(() => expect(swr.mutate).toHaveBeenCalled());
  });

  it("opens the editor empty for a new entry and filled for an existing one", async () => {
    swr.data.set(KNOWLEDGE_KEY, [entry()]);
    render(<KnowledgeEntries />);

    fireEvent.click(screen.getByText("assistantAdmin.knowledge.add"));
    expect(await screen.findByText("assistantAdmin.knowledge.createTitle")).toBeInTheDocument();
    fireEvent.click(screen.getByText("common.cancel"));

    fireEvent.click(screen.getByLabelText('assistantAdmin.knowledge.edit:{"title":"Ballwagen"}'));
    expect(await screen.findByText("assistantAdmin.knowledge.editTitle")).toBeInTheDocument();
    expect(screen.getByLabelText("assistantAdmin.knowledge.fields.title")).toHaveValue("Ballwagen");
  });

  it("offers the read log for a sensitive entry only", async () => {
    swr.data.set(KNOWLEDGE_KEY, [entry(), entry({ id: 2, title: "Schrank-PIN", sensitive: true })]);
    swr.data.set("/admin/assistant/knowledge/2/access", []);
    render(<KnowledgeEntries />);

    expect(screen.queryByLabelText('assistantAdmin.knowledge.access:{"title":"Ballwagen"}')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('assistantAdmin.knowledge.access:{"title":"Schrank-PIN"}'));
    expect(await screen.findByText("assistantAdmin.knowledge.accessEmpty")).toBeInTheDocument();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByText("assistantAdmin.knowledge.accessEmpty")).not.toBeInTheDocument());
  });
});
