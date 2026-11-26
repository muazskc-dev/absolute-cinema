import { useRoomArt } from "../../hooks/use-room-art";
import { cn } from "../../lib/cn";
import { initial } from "../../lib/format";
import type { RoomSummary } from "../../lib/rooms/types";

/** The last frame watched in this room, or its initial. */
export function RoomArt({
  room,
  className,
  placeholderClassName,
}: {
  room: RoomSummary;
  className?: string;
  placeholderClassName?: string;
}) {
  const frame = useRoomArt(room.id);
  if (frame) {
    return <img src={frame} alt="" className={cn("bg-surface-2 object-cover", className)} />;
  }
  return (
    <span
      aria-hidden
      className={cn(
        "flex items-center justify-center overflow-hidden bg-surface-2 text-[28px] font-medium text-ink-muted",
        className,
        placeholderClassName,
      )}
    >
      {initial(room.name)}
    </span>
  );
}
