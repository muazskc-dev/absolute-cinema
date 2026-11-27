import { LogIn, Play, Plus, UserPlus } from "lucide-react";

import { lobbySections, remainingLabel } from "../../lib/rooms/lobby";
import type { RoomSummary, RoomsTab } from "../../lib/rooms/types";
import { useAppStore } from "../../stores/app-store";
import { PageContainer, SectionHeader } from "../../components/layout/Page";
import { NewRoomCard, ROOM_GRID, RoomCard } from "../../components/room/RoomCard";
import { RoomArt } from "../../components/room/RoomArt";
import { Button } from "../../components/ui/Button";

const ROW = 4;
const HERO =
  "relative flex min-h-[300px] overflow-hidden rounded-2xl border border-line-subtle bg-surface-1";

function Hero({ room }: { room: RoomSummary }) {
  const { openRoom } = useAppStore();
  const together = room.participantCount >= 2;
  // False until the server has answered; nothing is claimed about the other seat.
  const known = room.participantCount > 0;
  const partner = room.partnerDisplayName ?? "your partner";
  const remaining = remainingLabel(room.progress);
  const watched =
    remaining && room.progress
      ? Math.round((room.progress.positionSec / room.progress.durationSec) * 100)
      : null;

  return (
    <section aria-labelledby="hero-title" className={HERO}>
      <RoomArt
        room={room}
        className="absolute inset-0 size-full"
        placeholderClassName="justify-end pr-[16%] text-[120px]"
      />
      <div className="relative flex w-[62%] min-w-0 flex-col justify-end bg-gradient-to-r from-black via-black/90 to-black/0 p-8 pr-16">
        <h1
          id="hero-title"
          title={room.name}
          className="truncate text-[34px] font-[650] leading-tight tracking-[-0.02em] text-ink"
        >
          {room.name}
        </h1>
        {known ? (
          <p className="mt-1 truncate text-[14px] text-ink">
            {together ? `With ${partner}` : "Waiting for a second person"}
          </p>
        ) : null}
        {together && room.lastMediaLabel ? (
          <p className="truncate text-[12px] text-ink-secondary" title={room.lastMediaLabel}>
            {room.lastMediaLabel}
          </p>
        ) : null}
        {watched != null ? (
          <div className="mt-3 flex max-w-[320px] items-center gap-3">
            <div
              role="progressbar"
              aria-label="Watched"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={watched}
              className="h-1 flex-1 overflow-hidden rounded-full bg-white/20"
            >
              <div className="h-full bg-ink" style={{ width: `${watched}%` }} />
            </div>
            <span className="shrink-0 text-[11px] text-ink-secondary">{remaining}</span>
          </div>
        ) : null}
        <div className="mt-5">
          <Button
            variant="primary"
            size="lg"
            pill
            icon={known && !together ? <UserPlus size={15} /> : <Play size={15} fill="currentColor" />}
            onClick={() => openRoom(room.id)}
          >
            {together ? "Watch together" : known ? "Invite" : "Open room"}
          </Button>
        </div>
      </div>
    </section>
  );
}

function Welcome() {
  const { openDialog } = useAppStore();
  return (
    <section aria-labelledby="welcome-title" className={`${HERO} flex-col justify-end p-8`}>
      <h1 id="welcome-title" className="text-[34px] font-[650] tracking-[-0.02em] text-ink">
        Movie night for two
      </h1>
      <p className="mt-1 text-[14px] text-ink-secondary">
        Start a room and send the link, or join with the link you were sent.
      </p>
      <div className="mt-5 flex gap-3">
        <Button
          variant="primary"
          size="lg"
          pill
          icon={<Plus size={15} />}
          onClick={() => openDialog({ kind: "create-room" })}
        >
          New room
        </Button>
        <Button
          size="lg"
          pill
          icon={<LogIn size={15} />}
          onClick={() => openDialog({ kind: "join-room" })}
        >
          Join with link
        </Button>
      </div>
    </section>
  );
}

function Row({
  id,
  title,
  rooms,
  tab,
  addCard,
}: {
  id: string;
  title: string;
  rooms: RoomSummary[];
  tab: RoomsTab;
  addCard: boolean;
}) {
  const { navigate } = useAppStore();
  // The "New room" card takes one slot so the row never wraps.
  const limit = addCard ? ROW - 1 : ROW;

  return (
    <section aria-labelledby={id} className="mt-8">
      <SectionHeader
        id={id}
        title={title}
        action={
          rooms.length > limit ? (
            <Button variant="ghost" size="sm" onClick={() => navigate({ kind: "rooms", tab })}>
              See all
            </Button>
          ) : undefined
        }
      />
      <div className={ROOM_GRID}>
        {rooms.slice(0, limit).map((room) => (
          <RoomCard key={room.id} room={room} />
        ))}
        {addCard ? <NewRoomCard /> : null}
      </div>
    </section>
  );
}

export function HomeScreen() {
  const { rooms } = useAppStore();
  const { hero, open, ended } = lobbySections(rooms);
  const anyRoom = hero !== null || ended.length > 0;

  return (
    <PageContainer wide>
      {hero ? <Hero room={hero} /> : <Welcome />}
      {open.length > 0 || (anyRoom && ended.length === 0) ? (
        <Row
          id="open-rooms"
          title="Open rooms"
          rooms={open}
          tab="open"
          addCard={ended.length === 0}
        />
      ) : null}
      {ended.length > 0 ? (
        <Row id="earlier-nights" title="Earlier nights" rooms={ended} tab="ended" addCard />
      ) : null}
    </PageContainer>
  );
}
