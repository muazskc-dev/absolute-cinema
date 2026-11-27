import { LogIn, Plus } from "lucide-react";

import { formatRelativeTime } from "../../lib/format";
import { isRoomDormant, type RoomSummary } from "../../lib/rooms/types";
import { useAppStore } from "../../stores/app-store";
import { RoomActionMenu } from "./RoomActionMenu";
import { RoomArt } from "./RoomArt";

export const ROOM_GRID = "grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4";

const ART = "aspect-video w-full rounded-2xl border border-line-subtle";
const LIFT =
  "card-lift transition-transform duration-150 ease-out group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100";

function statusText(room: RoomSummary): string | null {
  if (room.archived) return "Archived";
  if (isRoomDormant(room)) return "Ended";
  if (room.participantCount === 0) return null; // Not heard from the server yet.
  return room.participantCount >= 2 ? "Two joined" : "Waiting for a second person";
}

export function RoomCard({ room }: { room: RoomSummary }) {
  const { openRoom, unarchiveRoom, navigate } = useAppStore();
  const open = () => {
    if (room.archived) unarchiveRoom(room.id);
    else if (isRoomDormant(room)) navigate({ kind: "room", roomId: room.id });
    else openRoom(room.id);
  };
  const partner = room.partnerDisplayName
    ? `With ${room.partnerDisplayName}`
    : room.participantCount > 0
      ? "No one else yet"
      : null;
  const meta = [partner, formatRelativeTime(room.lastActiveAt)].filter(Boolean).join(" · ");

  return (
    <article className="min-w-0">
      <button
        type="button"
        onClick={open}
        aria-label={room.archived ? `Restore ${room.name}` : `Open ${room.name}`}
        className="group block w-full rounded-2xl text-left"
      >
        <RoomArt room={room} className={`${ART} ${LIFT}`} />
      </button>
      <div className="mt-2 flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[13px] font-medium text-ink" title={room.name}>
            {room.name}
          </h3>
          <p className="truncate text-[11px] text-ink-secondary" title={meta}>
            {meta}
          </p>
          <p className="truncate text-[11px] text-ink-secondary">{statusText(room)}</p>
        </div>
        <RoomActionMenu room={room} />
      </div>
    </article>
  );
}

export function NewRoomCard() {
  const { openDialog } = useAppStore();
  return (
    <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 self-start rounded-2xl border border-dashed border-line">
      <button
        type="button"
        onClick={() => openDialog({ kind: "create-room" })}
        className="flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[12px] font-medium text-canvas hover:bg-white"
      >
        <Plus size={14} aria-hidden />
        New room
      </button>
      <button
        type="button"
        onClick={() => openDialog({ kind: "join-room" })}
        className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] text-ink-secondary hover:text-ink"
      >
        <LogIn size={12} aria-hidden />
        or join with a link
      </button>
    </div>
  );
}
