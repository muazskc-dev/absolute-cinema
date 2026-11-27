import { useRef, useState, type ReactNode } from "react";
import { Archive, ArrowLeft, Copy, Link2, LogOut, Trash2 } from "lucide-react";

import { cn } from "../../lib/cn";
import { initial } from "../../lib/format";
import type { RoomSummary } from "../../lib/rooms/types";
import { useAppStore } from "../../stores/app-store";
import { Button } from "../../components/ui/Button";
import { ContextMenu, type ContextMenuItem } from "../../components/ui/ContextMenu";
import { Popover } from "../../components/ui/Popover";
import { InviteLink } from "../../components/room/InviteLink";

function Seat({ name }: { name: string | undefined }) {
  return (
    <span
      title={name ?? "Empty seat"}
      className={cn(
        "grid size-7 place-items-center rounded-full border text-[11px] font-medium",
        name
          ? "border-canvas bg-surface-3 text-ink"
          : "border-dashed border-line bg-canvas text-ink-muted",
      )}
    >
      <span aria-hidden>{name ? initial(name) : ""}</span>
      <span className="sr-only">{name ?? "Empty seat"}</span>
    </span>
  );
}

export function RoomTopBar({
  room,
  statusText,
  actions,
}: {
  room: RoomSummary;
  statusText: string;
  actions?: ReactNode;
}) {
  const { me, navigate, openDialog, archiveRoom, endRoom, copyInvitation } = useAppStore();
  const inviteRef = useRef<HTMLButtonElement>(null);
  const [inviteOpen, setInviteOpen] = useState(false);

  const menuItems: ContextMenuItem[] = [
    {
      label: "Copy invitation",
      icon: <Copy size={14} />,
      onSelect: () => void copyInvitation(room),
    },
    {
      label: "Archive room",
      icon: <Archive size={14} />,
      separatorBefore: true,
      onSelect: () => archiveRoom(room.id),
    },
    {
      label: room.isHost ? "End room" : "Leave room",
      icon: <LogOut size={14} />,
      onSelect: () => void endRoom(room.id),
    },
    {
      label: "Delete room",
      icon: <Trash2 size={14} />,
      separatorBefore: true,
      onSelect: () => openDialog({ kind: "delete-room", roomId: room.id }),
    },
  ];

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line-subtle px-4">
      <button
        type="button"
        onClick={() => navigate({ kind: "rooms" })}
        aria-label="Back to My rooms"
        title="Back to My rooms"
        className="grid size-8 shrink-0 place-items-center rounded-full text-ink-secondary transition-colors duration-100 hover:bg-surface-2 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <ArrowLeft size={16} />
      </button>
      <h1 title={room.name} className="min-w-0 truncate text-[15px] font-medium text-ink">
        {room.name}
      </h1>
      <div className="flex shrink-0 items-center -space-x-1.5">
        <Seat name={me?.displayName ?? "You"} />
        {room.participantCount > 0 ? (
          <Seat
            name={room.participantCount >= 2 ? (room.partnerDisplayName ?? "Your partner") : undefined}
          />
        ) : null}
      </div>
      <p
        aria-live="polite"
        title={statusText}
        className="max-w-[40%] shrink-0 truncate text-[12px] text-ink-secondary"
      >
        {statusText}
      </p>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {actions}
        <div className="relative">
          <Button
            ref={inviteRef}
            size="sm"
            pill
            icon={<Link2 size={14} />}
            onClick={() => setInviteOpen((open) => !open)}
            aria-expanded={inviteOpen}
            aria-haspopup="dialog"
          >
            Invite
          </Button>
          <Popover
            open={inviteOpen}
            onClose={() => setInviteOpen(false)}
            anchorRef={inviteRef}
            label="Room invitation"
            className="w-[340px]"
          >
            <h2 className="text-[14px] font-medium text-ink">Invite your partner</h2>
            <p className="mt-1 text-[11px] leading-4 text-ink-secondary">
              A room holds exactly two people. The link works until the room ends.
            </p>
            <div className="mt-3">
              <InviteLink room={room} />
            </div>
          </Popover>
        </div>
        <ContextMenu label={`Room actions for ${room.name}`} items={menuItems} />
      </div>
    </header>
  );
}
