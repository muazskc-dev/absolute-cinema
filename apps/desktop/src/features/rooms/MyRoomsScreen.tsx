import { useState, type KeyboardEvent } from "react";
import { Search } from "lucide-react";

import { cn } from "../../lib/cn";
import {
  isRoomActive,
  isRoomDormant,
  type RoomSummary,
  type RoomsTab,
} from "../../lib/rooms/types";
import { useAppStore } from "../../stores/app-store";
import { PageContainer, PageHeader } from "../../components/layout/Page";
import { NewRoomCard, ROOM_GRID, RoomCard } from "../../components/room/RoomCard";
import { Input } from "../../components/ui/Input";

const TABS: {
  id: RoomsTab;
  label: string;
  empty: string;
  matches: (room: RoomSummary) => boolean;
}[] = [
  { id: "open", label: "Open", empty: "No open rooms.", matches: (r) => !r.archived && isRoomActive(r) },
  { id: "ended", label: "Ended", empty: "No ended rooms yet.", matches: (r) => !r.archived && isRoomDormant(r) },
  { id: "archived", label: "Archived", empty: "Nothing archived.", matches: (r) => r.archived },
];

export function MyRoomsScreen({ tab = "open" }: { tab?: RoomsTab }) {
  const { rooms, navigate } = useAppStore();
  const [search, setSearch] = useState("");
  const current = TABS.find((candidate) => candidate.id === tab) ?? TABS[0];

  const needle = search.trim().toLowerCase();
  const visible = rooms
    .filter(current.matches)
    .filter((room) =>
      `${room.name} ${room.partnerDisplayName ?? ""}`.toLowerCase().includes(needle),
    )
    .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = TABS[(TABS.indexOf(current) + step + TABS.length) % TABS.length];
    navigate({ kind: "rooms", tab: next.id });
    document.getElementById(`rooms-tab-${next.id}`)?.focus();
  };

  return (
    <PageContainer wide>
      <PageHeader title="My rooms" />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Room filter" onKeyDown={onTabKey} className="flex gap-1">
          {TABS.map((item) => {
            const selected = item.id === current.id;
            return (
              <button
                key={item.id}
                id={`rooms-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="rooms-panel"
                tabIndex={selected ? 0 : -1}
                onClick={() => navigate({ kind: "rooms", tab: item.id })}
                className={cn(
                  "rounded-full px-4 py-1.5 text-[12px] transition-colors duration-100",
                  selected
                    ? "bg-ink font-medium text-canvas"
                    : "bg-surface-2 text-ink-secondary hover:text-ink",
                )}
              >
                {item.label} {rooms.filter(item.matches).length}
              </button>
            );
          })}
        </div>
        <div className="ml-auto w-[260px]">
          <Input
            aria-label="Search rooms"
            placeholder="Search rooms or partners"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            leading={<Search size={14} />}
          />
        </div>
      </div>

      <div id="rooms-panel" role="tabpanel" aria-labelledby={`rooms-tab-${current.id}`}>
        {visible.length === 0 ? (
          <p className="pb-4 text-[13px] text-ink-secondary">
            {needle ? "No rooms match your search." : current.empty}
          </p>
        ) : null}
        <div className={ROOM_GRID}>
          {visible.map((room) => (
            <RoomCard key={room.id} room={room} />
          ))}
          {current.id === "open" && !needle ? <NewRoomCard /> : null}
        </div>
      </div>
    </PageContainer>
  );
}
