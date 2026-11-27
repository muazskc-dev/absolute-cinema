import { useEffect, useState } from "react";
import { ArchiveRestore, Moon, Unplug } from "lucide-react";

import { captureSettled } from "../../hooks/use-room-art";
import { useTheaterMode } from "../../hooks/use-theater-mode";
import { isTauriRuntime, mpv } from "../../lib/mpv";
import { useAppStore } from "../../stores/app-store";
import { PageContainer } from "../../components/layout/Page";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { Notice } from "../../components/ui/Notice";
import { ChatPanel } from "../chat/ChatPanel";
import { CinemaRoom } from "../player/CinemaRoom";
import { WaitingRoom } from "./WaitingRoom";

export function RoomScreen({ roomId }: { roomId: string }) {
  const { rooms, navigate, unarchiveRoom, chatByRoom } = useAppStore();
  // null until the user chooses; the watch screen starts with chat open.
  const [chatChoice, setChatChoice] = useState<boolean | null>(null);
  const [seen, setSeen] = useState(0);

  const room = rooms.find((candidate) => candidate.id === roomId);
  const inCinema = room?.status === "live" || room?.status === "reconnecting";
  const chatOpen = chatChoice ?? inCinema;
  const partnerMessages = (chatByRoom[roomId] ?? []).filter(
    (message) => message.author === "partner",
  ).length;
  const unread = chatOpen ? 0 : Math.max(0, partnerMessages - seen);
  const { theater, toggle: toggleTheater, exit: exitTheater } = useTheaterMode();
  const watching = inCinema && !room?.archived;

  // Closing the watch screen, for any reason, ends its player: no sound carries
  // on, and one room's film is never proposed into another room.
  useEffect(() => {
    if (!watching || !isTauriRuntime()) return;
    return () =>
      // Read the capture queue only after every cleanup has run, so the frame
      // taken on the way out still has an engine.
      void Promise.resolve()
        .then(captureSettled)
        .then(() => mpv.stop())
        .catch(() => {});
  }, [roomId, watching]);

  // Theater mode belongs to the watch screen only.
  useEffect(() => {
    if (!watching) exitTheater();
  }, [exitTheater, watching]);

  useEffect(() => {
    if (chatOpen) setSeen(partnerMessages);
  }, [chatOpen, partnerMessages]);

  if (!room) {
    return (
      <PageContainer>
        <EmptyState
          icon={<Unplug size={17} />}
          title="This room is unavailable."
          description="It may have been removed from this device's history."
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate({ kind: "rooms" })}
            >
              Back to My rooms
            </Button>
          }
          className="mt-10 rounded-xl border border-line-subtle"
        />
      </PageContainer>
    );
  }

  if (room.archived) {
    return (
      <PageContainer>
        <div className="mt-8 flex flex-col gap-4">
          <Notice icon={<ArchiveRestore size={14} />} title="Room archived">
            Archived rooms stay recoverable. Restore {room.name} before opening
            it again.
          </Notice>
          <div className="flex gap-2">
            <Button
              variant="primary"
              icon={<ArchiveRestore size={15} />}
              onClick={() => unarchiveRoom(room.id)}
            >
              Restore room
            </Button>
            <Button variant="ghost" onClick={() => navigate({ kind: "rooms", tab: "archived" })}>
              Back to My rooms
            </Button>
          </div>
        </div>
      </PageContainer>
    );
  }

  if (room.status === "dormant") {
    return (
      <PageContainer>
        <div className="mt-8 flex flex-col gap-4">
          <Notice icon={<Moon size={14} />} title="Room ended">
            {room.name} has ended and cannot be reopened. Start a new room from
            Home to keep watching.
          </Notice>
          <div>
            <Button variant="secondary" onClick={() => navigate({ kind: "rooms", tab: "ended" })}>
              Back to My rooms
            </Button>
          </div>
        </div>
      </PageContainer>
    );
  }

  const toggleChat = () => setChatChoice(!chatOpen);

  return (
    <div className="flex h-full min-h-0">
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
        {inCinema ? (
          <CinemaRoom
            room={room}
            chatOpen={chatOpen}
            unread={unread}
            onToggleChat={toggleChat}
            theater={theater}
            onToggleTheater={toggleTheater}
            onExitTheater={exitTheater}
          />
        ) : (
          <WaitingRoom
            room={room}
            chatOpen={chatOpen}
            unread={unread}
            onToggleChat={toggleChat}
          />
        )}
      </div>

      {chatOpen && !theater ? <ChatPanel room={room} onClose={() => setChatChoice(false)} /> : null}
    </div>
  );
}
