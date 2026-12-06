import { localStorage } from "@/lib/local-storage";
import type { PushPermissionStatus } from "./registration";

/**
 * Push pre-permission (#237). § 25(1) TDDDG asks for "klare und umfassende
 * Informationen" before the OS prompt, and iOS only ever shows that prompt
 * once — so the app explains first, and a "Später" costs nothing. The
 * deferral is per device. Profile's Mitteilungen screen asks the OS itself
 * (#398), after which the deferral is never read again.
 */
export const PUSH_PROMPT_DEFERRED_KEY = "push_prompt_deferred";

export type PushFlow = "register" | "prompt" | "none";

export function decidePushFlow({
  isDevice,
  signedIn,
  status,
  deferred,
}: {
  isDevice: boolean;
  signedIn: boolean;
  status: PushPermissionStatus;
  deferred: boolean;
}): PushFlow {
  if (!isDevice || !signedIn) return "none";
  if (status === "granted") return "register";
  if (status === "undetermined" && !deferred) return "prompt";
  return "none";
}

/** Pathname of the sign-in sheet (`app/(auth)/sign-in.tsx`; the group adds no segment). */
const SIGN_IN_PATH = "/sign-in";

/**
 * Whether the pre-permission sheet has to wait for the screen at `pathname`.
 *
 * The session appears while the sign-in sheet is still up: it first focuses
 * Today underneath and only then dismisses itself (`lib/auth/sign-in-exit.ts`).
 * A sheet pushed in that window lands on top of sign-in, and sign-in's
 * `dismiss` then closes *it* instead, which also wrote the deferral, so the
 * explanation was shown for a moment and never again.
 */
export function holdsPushPrompt(pathname: string): boolean {
  return pathname === SIGN_IN_PATH;
}

/**
 * How long to wait after the sign-in sheet has gone before presenting the
 * pre-permission sheet. UIKit drops a presentation requested while a
 * dismissal is still animating; the page-sheet dismissal takes about half a
 * second.
 */
export const PUSH_PROMPT_SETTLE_MS = 700;

export async function readPushPromptDeferred(): Promise<boolean> {
  try {
    return (await localStorage.getItem(PUSH_PROMPT_DEFERRED_KEY)) === "1";
  } catch {
    return false;
  }
}

async function deferPushPrompt(): Promise<void> {
  await localStorage.setItem(PUSH_PROMPT_DEFERRED_KEY, "1");
}

/**
 * Record that the pre-permission sheet closed without a decision reaching the
 * OS. Only a dismissal a signed-in user actually saw counts (#252): the sheet
 * also unmounts when its `Redirect` bounces a `dragons://push-permission`
 * link opened signed out, and deferring there would suppress the automatic
 * sheet after the next sign-in. Profile's Mitteilungen screen asks the OS
 * directly (#398), and once the OS has answered the flag is never read again.
 */
export async function recordPushSheetDismissal(sawSession: boolean): Promise<void> {
  if (!sawSession) return;
  await deferPushPrompt();
}


const STATUS_LABEL_KEYS: Record<PushPermissionStatus, string> = {
  granted: "push.statusGranted",
  denied: "push.statusDenied",
  undetermined: "push.statusUndetermined",
};

export function pushStatusLabelKey(status: PushPermissionStatus): string {
  return STATUS_LABEL_KEYS[status];
}

/**
 * What the Mitteilungen screen in Profile offers (#398): the OS prompt while
 * it has not been asked, the system settings afterwards — iOS lets the
 * switch be flipped only there. `null` while the status is still being read.
 */
export function notificationsAction(
  status: PushPermissionStatus | null,
): "request" | "openSettings" | null {
  if (status === null) return null;
  return status === "undetermined" ? "request" : "openSettings";
}

/** What the club sends and how, shown before the OS is asked (#237, #398). */
export const PUSH_POINTS = ["push.point1", "push.point2", "push.point3", "push.point4"] as const;
