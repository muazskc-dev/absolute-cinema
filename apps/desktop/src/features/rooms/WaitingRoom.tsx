import {
  ArrowRight,
  LogOut,
  MessageSquare,
  UserPlus,
} from "lucide-react";

import {
  formatDateTime,
  formatRelativeTime,
  pluralize,
} from "../../lib/format";
import type { RoomSummary } from "../../lib/rooms/types";
import { useAppStore } from "../../stores/app-store";
import { RoomTopBar } from "../player/RoomTopBar";
import { InviteLink } from "../../components/room/InviteLink";
import { ParticipantIndicator } from "../../components/room/ParticipantIndicator";
import { RoomStatus } from "../../components/room/RoomStatus";
import { Button } from "../../components/ui/Button";

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line-subtle py-2 last:border-b-0">
      <span className="text-[10px] uppercase tracking-[0.12em] text-ink-secondary">
        {label}
      </span>
      <span className="min-w-0 text-right text-[11px] leading-4 text-ink">
        {children}
      </span>
    </div>
  );
}

const STEPS = [
  {
    title: "Send the invitation",
    body: "Copy the link and give it to the other participant.",
  },
  {
    title: "They join",
    body: "A second participant joins with the link.",
  },
  {
    title: "Cinema opens",
    body: "Chat and the shared player open for both of you.",
  },
];

export function WaitingRoom({
  room,
  chatOpen,
  onOpenChat,
}: {
  room: RoomSummary;
  chatOpen: boolean;
  onOpenChat: () => void;
}) {
  const { endRoom, chatByRoom } = useAppStore();
  const messageCount = chatByRoom[room.id]?.length ?? 0;

  return (
    <>
      <RoomTopBar
        room={room}
        statusText="Waiting for a second person"
        actions={
          <Button
            size="sm"
            pill
            variant={chatOpen ? "secondary" : "ghost"}
            icon={<MessageSquare size={14} />}
            onClick={onOpenChat}
            aria-expanded={chatOpen}
          >
            Chat
          </Button>
        }
      />
    <div className="mx-auto w-full max-w-[1180px] px-6 py-6">

      <div className="mt-6 grid grid-cols-1 gap-6 min-[1180px]:grid-cols-[1.618fr_1fr]">
        <div className="min-w-0">
          <section className="overflow-hidden rounded-xl border border-line bg-surface-1">
            <div className="border-b border-line-subtle px-7 py-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <RoomStatus room={room} />
              </div>

              <div className="mt-5 flex items-start gap-4">
                <span className="mt-0.5 grid size-11 shrink-0 place-items-center rounded-full border border-line text-ink-secondary">
                  <UserPlus size={18} aria-hidden />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[22px] font-[550] leading-7 tracking-[-0.015em] text-ink">
                    Waiting for the other participant
                  </h2>
                  <p className="mt-2 max-w-[52ch] text-[13px] leading-6 text-ink-secondary">
                    The room exists and its invitation is ready. A second participant is required before the cinema opens.
                  </p>
                </div>
              </div>

              {(
                <>
                  <div className="mt-6">
                    <p className="mb-2 text-[10px] uppercase tracking-[0.14em] text-ink-secondary">
                      Invitation link
                    </p>
                    <InviteLink room={room} />
                  </div>

                  <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line-subtle pt-5">
                    <Button
                      variant="secondary"
                      icon={<MessageSquare size={15} />}
                      onClick={onOpenChat}
                    >
                      Open chat
                    </Button>
                  </div>

                </>
              )}
            </div>

            <div className="grid grid-cols-1 divide-y divide-line-subtle sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {STEPS.map((step, index) => (
                <div key={step.title} className="px-5 py-4">
                  <span className="font-mono text-[10px] text-ink-secondary">
                    0{index + 1}
                  </span>
                  <p className="mt-1 text-[12px] font-medium text-ink">
                    {step.title}
                  </p>
                  <p className="mt-1 text-[11px] leading-4 text-ink-secondary">
                    {step.body}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <p className="mt-3 flex items-start gap-2 text-[11px] leading-4 text-ink-secondary">
            <ArrowRight size={12} className="mt-0.5 shrink-0" aria-hidden />
            The cinema opens as soon as the second participant joins.
          </p>
        </div>

        <aside className="flex min-w-0 flex-col gap-4">
          <section className="rounded-xl border border-line-subtle bg-surface-1 p-4">
            <h2 className="text-[12px] font-medium text-ink">Room details</h2>
            <div className="mt-2">
              <DetailRow label="Status">
                <RoomStatus room={room} size="sm" />
              </DetailRow>
              <DetailRow label="Participants">
                <ParticipantIndicator count={room.participantCount} size="sm" />
              </DetailRow>
              <DetailRow label="Created">
                {formatDateTime(room.createdAt)}
              </DetailRow>
              <DetailRow label="Last active">
                {formatRelativeTime(room.lastActiveAt)}
              </DetailRow>
              <DetailRow label="Messages">
                {pluralize(messageCount, "message")}
              </DetailRow>
            </div>
          </section>

          <section className="rounded-xl border border-line-subtle bg-surface-1 p-4">
            <h2 className="text-[12px] font-medium text-ink">Room</h2>
            <div className="mt-3 flex flex-col gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                fullWidth
                icon={<LogOut size={14} />}
                onClick={() => void endRoom(room.id)}
              >
                {room.isHost ? "End room" : "Leave room"}
              </Button>
            </div>
          </section>
        </aside>
      </div>
    </div>
    </>
  );
}
