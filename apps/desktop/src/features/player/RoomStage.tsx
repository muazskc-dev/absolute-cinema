import { useEffect, useRef, useState, type ReactNode } from "react";
import { FolderOpen, Loader2, RefreshCw } from "lucide-react";

import type { RoomSync } from "../../hooks/use-room-sync";
import { playerStopped } from "../../hooks/use-room-art";
import { useVideoHost } from "../../hooks/use-video-host";
import { shortError } from "../../lib/format";
import { mpv } from "../../lib/mpv";
import type { RoomSummary } from "../../lib/rooms/types";
import { Button } from "../../components/ui/Button";

function Message({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 max-w-[440px] flex-col items-center px-6 text-center">
      <p className="text-[16px] font-medium text-ink">{title}</p>
      {detail ? (
        <p className="mt-1.5 max-w-full break-words text-[12px] leading-5 text-ink-secondary">
          {detail}
        </p>
      ) : null}
      {children ? <div className="mt-4">{children}</div> : null}
    </div>
  );
}

/** The video area. It starts the player by itself so nobody has to think about it. */
export function RoomStage({ sync, room }: { sync: RoomSync; room: RoomSummary }) {
  const { bridge } = sync;
  const { snapshot, tauri, busy, hasSnapshot } = bridge;
  const ref = useRef<HTMLDivElement>(null);
  const { videoActive } = useVideoHost(ref, bridge);

  // One automatic attempt per mount: a broken player must not restart in a loop.
  const attempted = useRef(false);
  const [settled, setSettled] = useState(false);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!tauri || !hasSnapshot || attempted.current) return;
    attempted.current = true;
    void (async () => {
      // The previous watch screen may still be closing the player, so the
      // snapshot cannot be trusted until it has finished.
      await playerStopped();
      const status = await mpv.status().catch(() => snapshot);
      if (!mounted.current) return;
      if (!(status.running && status.embedded)) {
        // The host has to exist first, or mpv opens a window of its own.
        await mpv.embedAttach().catch(() => {});
        if (!mounted.current) return;
        await (status.running ? bridge.restartEngine() : bridge.startEngine());
      }
      setSettled(true);
    })();
  }, [bridge, hasSnapshot, snapshot, tauri]);

  const retry = async () => {
    bridge.clearError();
    await mpv.embedAttach().catch(() => {});
    await bridge.restartEngine();
  };

  const error = bridge.error ?? snapshot.lastError;
  const dead = settled && busy === null && !(snapshot.running && snapshot.embedded);

  let content: ReactNode = null;
  if (videoActive) {
    content = null;
  } else if (!tauri) {
    content = <Message title="Open the desktop app to watch" />;
  } else if (error || dead) {
    content = (
      <Message
        title="The player ran into a problem."
        detail={error ? shortError(error, 240) : undefined}
      >
        <Button
          variant="primary"
          pill
          icon={<RefreshCw size={14} />}
          onClick={() => void retry()}
          disabled={busy !== null}
        >
          Try again
        </Button>
      </Message>
    );
  } else if (!snapshot.running) {
    content = (
      <p className="flex items-center gap-2 text-[12px] text-ink-secondary">
        <Loader2 size={15} className="animate-spin" aria-hidden />
        Getting the player ready…
      </p>
    );
  } else {
    content = (
      <Message
        title={room.lastMediaLabel ? "Open your copy of this film" : "Pick tonight's film"}
        detail={room.lastMediaLabel}
      >
        <Button
          variant="primary"
          size="lg"
          pill
          icon={<FolderOpen size={15} />}
          onClick={() => void bridge.openFile()}
          disabled={busy !== null}
        >
          Choose your copy
        </Button>
      </Message>
    );
  }

  return (
    <div
      ref={ref}
      role="region"
      aria-label="Video"
      className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black"
    >
      {content}
    </div>
  );
}
