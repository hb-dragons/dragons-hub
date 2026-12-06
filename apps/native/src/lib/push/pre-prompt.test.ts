import { beforeEach, describe, expect, it, vi } from "vitest";

const getItem = vi.fn();
const setItem = vi.fn();
vi.mock("@/lib/local-storage", () => ({
  localStorage: {
    getItem: (...a: unknown[]) => getItem(...a),
    setItem: (...a: unknown[]) => setItem(...a),
  },
}));

import {
  PUSH_PROMPT_DEFERRED_KEY,
  decidePushFlow,
  holdsPushPrompt,
  pushStatusLabelKey,
  notificationsAction,
  recordPushSheetDismissal,
  readPushPromptDeferred,
} from "@/lib/push/pre-prompt";

describe("decidePushFlow", () => {
  const base = { isDevice: true, signedIn: true, deferred: false } as const;

  it("registers silently when the OS already granted permission", () => {
    expect(decidePushFlow({ ...base, status: "granted" })).toBe("register");
  });

  it("shows the explanation when the OS has not been asked and the user has not deferred", () => {
    expect(decidePushFlow({ ...base, status: "undetermined" })).toBe("prompt");
  });

  it("stays quiet after a deferral", () => {
    expect(decidePushFlow({ ...base, status: "undetermined", deferred: true })).toBe("none");
  });

  it("stays quiet after a denial — Settings is the only way back", () => {
    expect(decidePushFlow({ ...base, status: "denied" })).toBe("none");
  });

  it("does nothing signed out or on a simulator", () => {
    expect(decidePushFlow({ ...base, status: "granted", signedIn: false })).toBe("none");
    expect(decidePushFlow({ ...base, status: "undetermined", isDevice: false })).toBe("none");
  });
});

describe("holdsPushPrompt", () => {
  it("holds the sheet back while the sign-in sheet is up", () => {
    expect(holdsPushPrompt("/sign-in")).toBe(true);
  });

  it("lets it through once sign-in has closed onto the tabs", () => {
    expect(holdsPushPrompt("/today")).toBe(false);
    expect(holdsPushPrompt("/")).toBe(false);
    expect(holdsPushPrompt("/profile")).toBe(false);
  });
});

describe("deferral storage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reads the deferral flag", async () => {
    getItem.mockResolvedValue("1");
    expect(await readPushPromptDeferred()).toBe(true);
    expect(getItem).toHaveBeenCalledWith(PUSH_PROMPT_DEFERRED_KEY);
  });

  it("treats a missing flag or a storage failure as not deferred", async () => {
    getItem.mockResolvedValue(null);
    expect(await readPushPromptDeferred()).toBe(false);
    getItem.mockRejectedValue(new Error("disk"));
    expect(await readPushPromptDeferred()).toBe(false);
  });

});

describe("recordPushSheetDismissal", () => {
  beforeEach(() => vi.clearAllMocks());

  it("defers after a signed-in dismissal, so the sheet does not reopen on relaunch", async () => {
    setItem.mockResolvedValue(undefined);
    await recordPushSheetDismissal(true);
    expect(setItem).toHaveBeenCalledWith(PUSH_PROMPT_DEFERRED_KEY, "1");
  });

  // #252: a `dragons://push-permission` link opened signed out is bounced by
  // the sheet's Redirect before the user ever reads it. Writing the deferral
  // there would suppress the automatic sheet after the next sign-in.
  it("writes nothing when the sheet only ever bounced a signed-out visitor", async () => {
    await recordPushSheetDismissal(false);
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe("pushStatusLabelKey", () => {
  it("maps every status to a locale key", () => {
    expect(pushStatusLabelKey("granted")).toBe("push.statusGranted");
    expect(pushStatusLabelKey("denied")).toBe("push.statusDenied");
    expect(pushStatusLabelKey("undetermined")).toBe("push.statusUndetermined");
  });
});

describe("notificationsAction", () => {
  // Profile's Mitteilungen screen (#398) asks the OS itself while it may, and
  // sends the user to the system settings once the OS has answered — iOS only
  // lets the switch be flipped there.
  it("asks the OS while it has not been asked", () => {
    expect(notificationsAction("undetermined")).toBe("request");
  });

  it.each(["granted", "denied"] as const)("opens the system settings once %s", (status) => {
    expect(notificationsAction(status)).toBe("openSettings");
  });

  it("offers nothing while the status is still being read", () => {
    expect(notificationsAction(null)).toBeNull();
  });
});
