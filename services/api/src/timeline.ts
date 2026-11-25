import {
  clampSeek,
  positionAt,
  type ClientMessage,
  type PlaybackTimeline,
} from "@absolute-cinema/protocol";

export type Intent = Extract<ClientMessage, { event: "playback.intent" }>["data"];

/** Like `positionAt`, but never rewinds while a scheduled start is still in the future. */
export const expectedPosition = (tl: PlaybackTimeline, now: number): number =>
  positionAt(tl, Math.max(now, tl.anchorServerTime));

/** Pure: the next timeline for an accepted intent. The caller checks revision and gating. */
export function applyIntent(
  tl: PlaybackTimeline,
  intent: Intent,
  userId: string,
  now: number,
  durationSec: number | null,
): PlaybackTimeline {
  const here = expectedPosition(tl, now);
  const next: PlaybackTimeline = {
    ...tl,
    anchorPosition: here,
    anchorServerTime: now,
    revision: tl.revision + 1,
    controllerId: userId,
  };
  switch (intent.action) {
    case "play":
      return { ...next, paused: false, anchorPosition: clampSeek(intent.position ?? here, durationSec) };
    case "pause":
      return { ...next, paused: true, anchorPosition: clampSeek(intent.position ?? here, durationSec) };
    case "seek":
      return { ...next, anchorPosition: clampSeek(intent.position, durationSec) };
    case "set_rate":
      return { ...next, playbackRate: intent.rate };
  }
}
