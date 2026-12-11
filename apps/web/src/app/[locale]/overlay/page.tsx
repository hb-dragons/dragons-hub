import { getServerApi } from "@/lib/api.server";
import type { BroadcastState } from "@dragons/shared";
import { OverlayClient } from "./overlay-client";
import { parseDelayMs } from "./overlay-delay";

const deviceId = process.env.NEXT_PUBLIC_SCOREBOARD_DEVICE_ID ?? "";

export default async function OverlayPage({
  searchParams,
}: {
  searchParams: Promise<{ delay?: string | string[] }>;
}) {
  const delayMs = parseDelayMs((await searchParams).delay);
  let initial: BroadcastState | null = null;
  if (deviceId) {
    try {
      initial = await (await getServerApi()).broadcast.state(deviceId);
    } catch {
      initial = null;
    }
  }
  return <OverlayClient deviceId={deviceId} initial={initial} delayMs={delayMs} />;
}
