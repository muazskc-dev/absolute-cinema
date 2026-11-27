import { Copy, LogOut, MessageSquare } from "lucide-react";

import { initial } from "../../lib/format";
import type { RoomSummary } from "../../lib/rooms/types";
import { useAppStore } from "../../stores/app-store";
import { RoomTopBar } from "../player/RoomTopBar";
import { ChatButton } from "../chat/ChatPanel";
import { InviteLink } from "../../components/room/InviteLink";
import { Button } from "../../components/ui/Button";

export function WaitingRoom({
  room,
  chatOpen,
  unread,
  onToggleChat,
}: {
  room: RoomSummary;
  chatOpen: boolean;
  unread: number;
  onToggleChat: () => void;
}) {
  const { me, endRoom, copyInvitation } = useAppStore();
  // False until the server has answered; the room may already have two people.
  const known = room.participantCount > 0;

  return (
    <div className="flex min-h-full flex-col">
      <RoomTopBar
        room={room}
        statusText={known ? "Waiting for a second person" : "Connecting…"}
        actions={<ChatButton open={chatOpen} unread={unread} onClick={onToggleChat} />}
      />

      <section
        aria-labelledby="invite-title"
        className="mx-auto flex w-full max-w-[460px] flex-1 flex-col items-center justify-center px-6 py-8 text-center"
      >
        {known ? (
          <>
            <div aria-hidden className="flex gap-4">
              <span className="grid size-16 place-items-center rounded-full bg-surface-3 text-[22px] font-medium text-ink">
                {initial(me?.displayName)}
              </span>
              <span className="size-16 rounded-full border-2 border-dashed border-line" />
            </div>
            <h2 id="invite-title" className="mt-6 text-[26px] font-[650] tracking-[-0.02em] text-ink">
              Invite your person
            </h2>
            <p className="mt-2 text-[14px] text-ink-secondary">
              This room is just for the two of you.
            </p>

            {room.inviteUrl ? (
              <Button
                variant="primary"
                size="lg"
                pill
                className="mt-6"
                icon={<Copy size={15} />}
                onClick={() => void copyInvitation(room)}
              >
                Copy invite link
              </Button>
            ) : null}
            <div className="mt-4 w-full">
              <InviteLink room={room} />
            </div>
          </>
        ) : (
          <h2 id="invite-title" className="text-[20px] font-medium text-ink">
            Connecting to your room…
          </h2>
        )}

        <div className="mt-6 flex gap-2">
          {chatOpen ? null : (
            <Button variant="ghost" pill icon={<MessageSquare size={14} />} onClick={onToggleChat}>
              Open chat
            </Button>
          )}
          <Button
            variant="ghost"
            pill
            icon={<LogOut size={14} />}
            onClick={() => void endRoom(room.id)}
          >
            {room.isHost ? "End room" : "Leave room"}
          </Button>
        </div>
      </section>
    </div>
  );
}
