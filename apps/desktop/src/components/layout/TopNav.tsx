import { LogIn, Plus, Settings } from "lucide-react";

import { cn } from "../../lib/cn";
import { initial } from "../../lib/format";
import { useAppStore } from "../../stores/app-store";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";

export function TopNav() {
  const { view, me, navigate, openDialog } = useAppStore();

  const link = (label: string, active: boolean, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-full px-3 py-1.5 text-[13px] transition-colors duration-100",
        active ? "font-medium text-ink" : "text-ink-secondary hover:text-ink",
      )}
    >
      {label}
    </button>
  );

  return (
    <header className="flex h-14 shrink-0 items-center gap-6 border-b border-line-subtle bg-canvas px-6">
      <button
        type="button"
        onClick={() => navigate({ kind: "home" })}
        className="shrink-0 rounded text-[13px] font-[650] tracking-[0.2em] text-ink"
      >
        ABSOLUTE CINEMA
      </button>
      <nav aria-label="Primary" className="flex items-center gap-1">
        {link("Lobby", view.kind === "home", () => navigate({ kind: "home" }))}
        {link("My rooms", view.kind === "rooms", () => navigate({ kind: "rooms" }))}
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          className="rounded-full"
          icon={<LogIn size={14} />}
          onClick={() => openDialog({ kind: "join-room" })}
        >
          Join with link
        </Button>
        <Button
          size="sm"
          variant="primary"
          className="rounded-full px-4"
          icon={<Plus size={14} />}
          onClick={() => openDialog({ kind: "create-room" })}
        >
          New room
        </Button>
        <IconButton
          label="Settings"
          icon={<Settings size={16} />}
          onClick={() => navigate({ kind: "settings" })}
        />
        {me ? (
          <span
            aria-hidden
            title={me.displayName}
            className="grid size-8 place-items-center rounded-full bg-surface-3 text-[12px] font-medium text-ink"
          >
            {initial(me.displayName)}
          </span>
        ) : null}
      </div>
    </header>
  );
}
