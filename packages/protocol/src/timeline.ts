import { z } from "zod";

import { EpochMs, MediaId, PlaybackRate, Seconds, UserId } from "./common";

export const PlaybackTimeline = z.strictObject({
  mediaId: MediaId.nullable(),
  anchorPosition: Seconds,
  anchorServerTime: EpochMs,
  playbackRate: PlaybackRate,
  paused: z.boolean(),
  revision: z.int().nonnegative(),
  controllerId: UserId.nullable(),
});
export type PlaybackTimeline = z.infer<typeof PlaybackTimeline>;

export const StateReason = z.enum([
  "intent",
  "initial",
  "buffering",
  "resume",
  "recovery",
]);
export type StateReason = z.infer<typeof StateReason>;

export const PlaybackState = PlaybackTimeline.extend({ reason: StateReason });
export type PlaybackState = z.infer<typeof PlaybackState>;

/** Where the shared timeline is at `serverNow` (epoch ms). */
export function positionAt(timeline: PlaybackTimeline, serverNow: number): number {
  if (timeline.paused || timeline.mediaId == null) return timeline.anchorPosition;
  const elapsed = (serverNow - timeline.anchorServerTime) / 1000;
  return Math.max(0, timeline.anchorPosition + elapsed * timeline.playbackRate);
}

/** Milliseconds; positive means the client is ahead of the timeline. */
export function driftMs(clientPosition: number, expectedPosition: number): number {
  return (clientPosition - expectedPosition) * 1000;
}

/** Clamp a seek to `[0, duration]`; an unknown duration only clamps below. */
export function clampSeek(position: number, durationSec: number | null): number {
  const lower = Math.max(0, position);
  return durationSec == null ? lower : Math.min(lower, durationSec);
}
