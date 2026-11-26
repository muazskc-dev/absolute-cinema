import { Copy, Link2 } from "lucide-react";

import type { RoomSummary } from "../../lib/rooms/types";
import { useAppStore } from "../../stores/app-store";
import { Button } from "../ui/Button";

export function InviteLink({ room }: { room: RoomSummary }) {
  const { copyInvitation } = useAppStore();
  const link = room.inviteUrl;

  if (!link) {
    return (
      <p className="text-[11px] leading-4 text-ink-secondary">
        The invitation link is only kept on the device that created the room.
      </p>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-2 rounded-md border border-line bg-surface-1 px-3 py-2">
        <Link2 size={14} className="shrink-0 text-ink-muted" aria-hidden />
        <code
          className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary"
          title={link}
        >
          {link}
        </code>
        <Button
          size="sm"
          variant="secondary"
          icon={<Copy size={13} />}
          onClick={() => void copyInvitation(room)}
        >
          Copy
        </Button>
      </div>
    </div>
  );
}
