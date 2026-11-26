import { positionAt, type PlaybackState, type PlaybackTimeline } from "@absolute-cinema/protocol";

import { formatRate } from "../format";

const JUMP_S = 2;

/** One chat line for something the other person did to playback, or null. */
export function describeActivity(
  prev: PlaybackTimeline,
  next: PlaybackState,
  who: string,
): string | null {
  if (next.reason !== "intent") return null;
  if (next.paused !== prev.paused) return `${who} ${next.paused ? "paused" : "pressed play"}`;
  if (next.playbackRate !== prev.playbackRate) {
    return `${who} set speed to ${formatRate(next.playbackRate)}`;
  }
  const jump = next.anchorPosition - positionAt(prev, next.anchorServerTime);
  if (jump > JUMP_S) return `${who} skipped ahead`;
  if (jump < -JUMP_S) return `${who} went back`;
  return null;
}
