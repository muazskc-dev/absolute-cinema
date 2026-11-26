import { isRoomActive, isRoomDormant, type RoomSummary, type WatchProgress } from "./types";

const newestFirst = (a: RoomSummary, b: RoomSummary) =>
  b.lastActiveAt.localeCompare(a.lastActiveAt);

export function remainingLabel(progress?: WatchProgress): string | null {
  if (!progress) return null;
  const { positionSec, durationSec } = progress;
  if (!Number.isFinite(positionSec) || !Number.isFinite(durationSec) || durationSec <= 0) {
    return null;
  }
  const remaining = durationSec - positionSec;
  return remaining < 60 ? null : `${Math.ceil(remaining / 60)} min left`;
}

/** What the lobby shows: the most recent open room up front, then two rows. */
export function lobbySections(rooms: RoomSummary[]): {
  hero: RoomSummary | null;
  open: RoomSummary[];
  ended: RoomSummary[];
} {
  const visible = rooms.filter((room) => !room.archived);
  const [hero = null, ...open] = visible.filter(isRoomActive).sort(newestFirst);
  return { hero, open, ended: visible.filter(isRoomDormant).sort(newestFirst) };
}
