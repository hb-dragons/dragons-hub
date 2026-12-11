// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { isValidElement } from "react";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve((k: string) => k),
}));

const getServerSessionMock = vi.fn();
vi.mock("@/lib/auth-server", () => ({ getServerSession: () => getServerSessionMock() }));

const unanswered = vi.fn();
vi.mock("@/lib/api.server", () => ({
  getServerApi: () => Promise.resolve({ assistant: { unanswered: (...a: unknown[]) => unanswered(...a) } }),
}));
vi.mock("@/components/admin/assistant/unanswered-questions", () => ({
  UnansweredQuestions: () => null,
}));
vi.mock("@/components/admin/assistant/knowledge-entries", () => ({
  KnowledgeEntries: () => null,
}));

import AssistantPage from "./page";

const session = (role: string | null) => ({ user: { id: "u1", name: "N", email: "a@b.c", role } });

/** Walk the returned tree for a prop by name. */
function findProp(node: unknown, name: string): unknown {
  if (!isValidElement(node)) return undefined;
  const props = node.props as Record<string, unknown> & { children?: unknown };
  if (name in props) return props[name];
  const children = Array.isArray(props.children) ? props.children : [props.children];
  for (const child of children) {
    const found = findProp(child, name);
    if (found !== undefined) return found;
  }
  return undefined;
}

describe("/admin/assistant", () => {
  beforeEach(() => {
    getServerSessionMock.mockReset();
    unanswered.mockReset();
  });

  it("is not found for anyone below settings:update", async () => {
    getServerSessionMock.mockResolvedValue(session("coach"));
    await expect(AssistantPage()).rejects.toThrow("NOT_FOUND");
    getServerSessionMock.mockResolvedValue(null);
    await expect(AssistantPage()).rejects.toThrow("NOT_FOUND");
    expect(unanswered).not.toHaveBeenCalled();
  });

  it("prefetches the first page under the key the list requests", async () => {
    const page = { items: [], total: 0 };
    getServerSessionMock.mockResolvedValue(session("admin"));
    unanswered.mockResolvedValue(page);

    const tree = await AssistantPage();

    expect(unanswered).toHaveBeenCalledWith({ limit: 50, offset: 0 });
    expect(findProp(tree, "value")).toEqual({
      fallback: { "/admin/assistant/unanswered?limit=50&offset=0": page },
    });
  });

  it("shows the API error instead of the list when the fetch fails", async () => {
    getServerSessionMock.mockResolvedValue(session("admin"));
    unanswered.mockRejectedValue(new Error("API down"));

    const tree = await AssistantPage();

    expect(findProp(tree, "message")).toBe("API down");
    expect(findProp(tree, "value")).toBeUndefined();
  });
});
