import { useEffect, useRef, useState } from "react";
import { MessageSquare, Send, X } from "lucide-react";

import { initial } from "../../lib/format";
import type { RoomSummary } from "../../lib/rooms/types";
import { useAppStore } from "../../stores/app-store";
import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";

function timeLabel(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function ChatButton({
  open,
  unread,
  onClick,
}: {
  open: boolean;
  unread: number;
  onClick: () => void;
}) {
  return (
    <Button
      size="sm"
      pill
      variant={open ? "secondary" : "ghost"}
      icon={<MessageSquare size={14} />}
      onClick={onClick}
      aria-expanded={open}
      aria-label={unread > 0 ? `Chat, ${unread} new` : undefined}
    >
      Chat
      {unread > 0 ? (
        <span
          aria-hidden
          className="grid h-4 min-w-4 place-items-center rounded-full bg-ink px-1 text-[10px] text-canvas"
        >
          {unread}
        </span>
      ) : null}
    </Button>
  );
}

/** Chat in the layout flow, so it never covers the video. */
export function ChatPanel({ room, onClose }: { room: RoomSummary; onClose: () => void }) {
  const { chatByRoom, sendChatMessage, me } = useAppStore();
  const messages = chatByRoom[room.id] ?? [];
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);

  useEffect(() => {
    const list = listRef.current;
    if (list && nearBottom.current) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  const send = () => {
    if (!draft.trim()) return;
    sendChatMessage(room.id, draft);
    setDraft("");
    nearBottom.current = true;
  };

  return (
    <aside
      aria-label="Chat"
      className="flex w-[288px] shrink-0 flex-col border-l border-line-subtle bg-surface-1"
    >
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-line-subtle pl-4 pr-3">
        <h2 className="text-[13px] font-medium text-ink">Chat</h2>
        <IconButton label="Close chat" icon={<X size={15} />} tooltip={false} onClick={onClose} />
      </header>

      <div
        ref={listRef}
        role="log"
        aria-label="Chat messages"
        tabIndex={0}
        onScroll={(event) => {
          const element = event.currentTarget;
          nearBottom.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < 48;
        }}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
      >
        {messages.length === 0 ? (
          <p className="py-8 text-center text-[12px] text-ink-secondary">
            Say hi while you pick a film.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {messages.map((message) => {
              if (message.author === "activity") {
                return (
                  <li
                    key={message.id}
                    className="break-words text-center text-[11px] text-ink-secondary"
                  >
                    {message.body}
                  </li>
                );
              }
              const mine = message.author === "you";
              const name = mine ? "You" : (room.partnerDisplayName ?? "Partner");
              return (
                <li key={message.id} className="flex gap-2.5">
                  <span
                    aria-hidden
                    className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-3 text-[11px] font-medium text-ink"
                  >
                    {initial(mine ? (me?.displayName ?? name) : name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline gap-2">
                      <span title={name} className="min-w-0 truncate text-[11px] font-medium text-ink">
                        {name}
                      </span>
                      <time dateTime={message.at} className="shrink-0 text-[10px] text-ink-secondary">
                        {timeLabel(message.at)}
                      </time>
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap text-[12px] leading-5 text-ink [overflow-wrap:anywhere]">
                      {message.body}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        className="flex shrink-0 items-end gap-2 border-t border-line-subtle p-3"
      >
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value.slice(0, 2000))}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send();
            }
          }}
          rows={1}
          placeholder="Write a message…"
          aria-label="Chat message"
          className="max-h-24 min-h-9 min-w-0 flex-1 resize-none rounded-2xl border border-line bg-canvas px-3 py-2 text-[12px] leading-[18px] text-ink outline-none [field-sizing:content] placeholder:text-ink-secondary focus-visible:ring-2 focus-visible:ring-white/90"
        />
        <IconButton
          type="submit"
          label="Send message"
          icon={<Send size={15} />}
          variant="secondary"
          tooltip={false}
          disabled={!draft.trim()}
          className="!size-9 !rounded-full"
        />
      </form>
    </aside>
  );
}
