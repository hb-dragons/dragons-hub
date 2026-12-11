// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import type { KnowledgeEntry } from "@dragons/shared";

const apiMock = vi.hoisted(() => ({
  createKnowledge: vi.fn(),
  updateKnowledge: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (k: string) => k,
}));
vi.mock("@/lib/api", () => ({ api: { assistant: apiMock } }));

import { KnowledgeEntryDialog } from "./knowledge-entry-dialog";

const EXISTING: KnowledgeEntry = {
  id: 9,
  title: "Hallenschlüssel",
  body: "Beim Hausmeister.",
  category: "Halle",
  audienceRoles: ["coach"],
  audienceTeamId: null,
  sensitive: false,
  validUntil: "2026-06-30",
  updatedBy: "Ada",
  updatedAt: "2026-12-11T10:00:00.000Z",
};

function renderDialog(entry: KnowledgeEntry | null) {
  const onSaved = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <KnowledgeEntryDialog
      entry={entry}
      teams={[]}
      open
      onOpenChange={onOpenChange}
      onSaved={onSaved}
    />,
  );
  return { onSaved, onOpenChange };
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(`assistantAdmin.knowledge.fields.${label}`), {
    target: { value },
  });

describe("KnowledgeEntryDialog", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it("saves only once title, text and category are filled, with the picked roles", async () => {
    apiMock.createKnowledge.mockResolvedValue({});
    const { onSaved, onOpenChange } = renderDialog(null);
    const save = screen.getByText("common.save").closest("button")!;

    expect(save).toBeDisabled();
    type("title", "Ballwagen");
    type("body", "Im Geräteraum links.");
    type("category", "Halle");
    fireEvent.click(screen.getByLabelText("users.roles.coach"));
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() =>
      expect(apiMock.createKnowledge).toHaveBeenCalledWith({
        title: "Ballwagen",
        body: "Im Geräteraum links.",
        category: "Halle",
        audienceRoles: ["coach"],
        audienceTeamId: null,
        sensitive: false,
        validUntil: null,
      }),
    );
    expect(onSaved).toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("updates an existing entry with the edited fields", async () => {
    apiMock.updateKnowledge.mockResolvedValue({});
    renderDialog(EXISTING);

    type("title", "Hallenschlüssel Nord");
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByText("common.save"));

    await waitFor(() =>
      expect(apiMock.updateKnowledge).toHaveBeenCalledWith(9, {
        title: "Hallenschlüssel Nord",
        body: "Beim Hausmeister.",
        category: "Halle",
        audienceRoles: ["coach"],
        audienceTeamId: null,
        sensitive: true,
        validUntil: "2026-06-30",
      }),
    );
  });

  it("unticks a role", async () => {
    apiMock.updateKnowledge.mockResolvedValue({});
    renderDialog(EXISTING);

    fireEvent.click(screen.getByLabelText("users.roles.coach"));
    fireEvent.click(screen.getByText("common.save"));

    await waitFor(() =>
      expect(apiMock.updateKnowledge).toHaveBeenCalledWith(9, expect.objectContaining({ audienceRoles: [] })),
    );
  });

  it("says so when saving fails and stays open", async () => {
    apiMock.updateKnowledge.mockRejectedValue(new Error("400"));
    const { onOpenChange } = renderDialog(EXISTING);

    fireEvent.click(screen.getByText("common.save"));

    expect(await screen.findByText("assistantAdmin.knowledge.saveFailed")).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
