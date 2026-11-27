import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Keyboard } from "lucide-react";

import { useMpvBridge } from "../../hooks/use-mpv-bridge";
import { useCaptureRoomArt } from "../../hooks/use-room-art";
import { useRoomSync, type RoomSync } from "../../hooks/use-room-sync";
import { shortError } from "../../lib/format";
import type { RoomSummary } from "../../lib/rooms/types";
import { useAppStore } from "../../stores/app-store";
import { Button } from "../../components/ui/Button";
import { Popover } from "../../components/ui/Popover";
import { Kbd } from "../../components/ui/Primitives";
import { ChatButton } from "../chat/ChatPanel";
import { PlayerControls } from "./PlayerControls";
import { RoomStage } from "./RoomStage";
import { RoomTopBar } from "./RoomTopBar";

const SHORTCUTS = [
  ["Space", "Play / pause"],
  ["← →", "5 seconds"],
  ["Shift ← →", "30 seconds"],
  ["↑ ↓", "Volume"],
  ["M", "Mute"],
  ["F", "Fullscreen"],
  ["C", "Chat"],
  ["Esc", "Leave fullscreen"],
] as const;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

function statusText(
  room: RoomSummary,
  sync: RoomSync,
  mediaProposed: boolean,
  partnerReady: boolean,
  connected: boolean,
): string {
  const partner = room.partnerDisplayName ?? "your partner";
  if (!connected) return "Reconnecting…";
  if (!mediaProposed) return "Choose a film to start";
  if (sync.needsFile) return "Choose your copy";
  if (sync.mismatch) return "Different file";
  if (!partnerReady) return `${partner} is opening their copy`;
  return "You're both ready";
}

function ShortcutsButton() {
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <Button
        ref={anchorRef}
        size="sm"
        variant="ghost"
        icon={<Keyboard size={16} />}
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
      />
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        label="Keyboard shortcuts"
        side="top"
        className="w-[240px]"
      >
        <dl className="flex flex-col gap-2">
          {SHORTCUTS.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between gap-3">
              <dt className="text-[11px] text-ink-secondary">{label}</dt>
              <dd>
                <Kbd>{key}</Kbd>
              </dd>
            </div>
          ))}
        </dl>
      </Popover>
    </div>
  );
}

function StageNotice({ text, action }: { text: string; action: { label: string; run: () => void } }) {
  return (
    <div
      role="alert"
      className="flex shrink-0 items-center gap-3 border-b border-line-subtle bg-surface-1 px-4 py-2"
    >
      <AlertTriangle size={14} className="shrink-0 text-ink-secondary" aria-hidden />
      <p title={text} className="min-w-0 flex-1 truncate text-[12px] text-ink">
        {text}
      </p>
      <Button size="sm" pill onClick={action.run} className="shrink-0">
        {action.label}
      </Button>
    </div>
  );
}

export function CinemaRoom({
  room,
  chatOpen,
  unread,
  onToggleChat,
  theater,
  onToggleTheater,
  onExitTheater,
}: {
  room: RoomSummary;
  chatOpen: boolean;
  unread: number;
  onToggleChat: () => void;
  theater: boolean;
  onToggleTheater: () => void;
  onExitTheater: () => void;
}) {
  const sync = useRoomSync(room.id, useMpvBridge());
  const bridge = sync.bridge;
  useCaptureRoomArt(room.id, bridge, sync.inSync);
  const { dialog, live, me, connection } = useAppStore();

  const {
    togglePause,
    seekBy,
    setVolume,
    toggleMute,
    snapshot,
  } = bridge;

  const state = live[room.id];
  const partnerId = state?.members.find((member) => member.userId !== me?.userId)?.userId;
  const status = statusText(
    room,
    sync,
    Boolean(state?.media),
    partnerId != null && Boolean(state?.readyBy.includes(partnerId)),
    connection === "open",
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (dialog != null || event.defaultPrevented) return;
      if (isTypingTarget(event.target)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // Space on a focused button must press that button.
      if (event.key === " " && event.target instanceof HTMLButtonElement) return;

      switch (event.key) {
        case " ":
        case "Spacebar":
          event.preventDefault();
          void togglePause();
          break;
        case "ArrowLeft":
          event.preventDefault();
          void seekBy(event.shiftKey ? -30 : -5);
          break;
        case "ArrowRight":
          event.preventDefault();
          void seekBy(event.shiftKey ? 30 : 5);
          break;
        case "ArrowUp":
          event.preventDefault();
          void setVolume(Math.min(100, snapshot.volume + 5));
          break;
        case "ArrowDown":
          event.preventDefault();
          void setVolume(Math.max(0, snapshot.volume - 5));
          break;
        case "m":
        case "M":
          event.preventDefault();
          void toggleMute();
          break;
        case "f":
        case "F":
          event.preventDefault();
          onToggleTheater();
          break;
        case "Escape":
          // An open menu or popover takes Escape first.
          if (!document.querySelector('[role="dialog"], [role="menu"]')) onExitTheater();
          break;
        case "c":
        case "C":
          event.preventDefault();
          onToggleChat();
          break;
        default:
          break;
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [
    dialog,
    onExitTheater,
    onToggleChat,
    onToggleTheater,
    seekBy,
    setVolume,
    snapshot.volume,
    toggleMute,
    togglePause,
  ]);

  // While there is no video the stage itself shows the error.
  const error = snapshot.path ? (bridge.error ?? snapshot.lastError) : null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-x-clip">
      {theater ? null : (
        <RoomTopBar
          room={room}
          statusText={status}
          actions={<ChatButton open={chatOpen} unread={unread} onClick={onToggleChat} />}
        />
      )}

      {sync.mismatch ? (
        <StageNotice
          text={`Different file. The room is set to ${sync.mismatch}.`}
          action={{ label: "Use my file", run: sync.adoptMyFile }}
        />
      ) : null}
      {error ? (
        <StageNotice
          text={shortError(error, 240)}
          action={
            bridge.error
              ? { label: "Dismiss", run: bridge.clearError }
              : { label: "Try again", run: () => void bridge.restartEngine() }
          }
        />
      ) : null}

      <RoomStage sync={sync} room={room} />

      <div className="shrink-0 bg-surface-1">
        <PlayerControls
          bridge={bridge}
          onToggleTheater={onToggleTheater}
          theater={theater}
          trailing={<ShortcutsButton />}
        />
      </div>
    </div>
  );
}
