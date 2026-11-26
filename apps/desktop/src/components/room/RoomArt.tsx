import { cn } from "../../lib/cn";
import { initial } from "../../lib/format";
import type { RoomSummary } from "../../lib/rooms/types";

export function RoomArt({ room, className }: { room: RoomSummary; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex items-center justify-center overflow-hidden bg-surface-2 text-[28px] font-medium text-ink-muted",
        className,
      )}
    >
      {initial(room.name)}
    </span>
  );
}
