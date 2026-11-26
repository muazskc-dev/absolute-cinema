import { isRoomActive, isRoomDormant, type RoomSummary } from "./types";

const newestFirst = (a: RoomSummary, b: RoomSummary) =>
  b.lastActiveAt.localeCompare(a.lastActiveAt);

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
