import { useEffect, useRef } from "react";

import { useAppStore } from "../../stores/app-store";
import { HomeScreen } from "../../features/home/HomeScreen";
import { MyRoomsScreen } from "../../features/rooms/MyRoomsScreen";
import { RoomScreen } from "../../features/rooms/RoomScreen";
import { SettingsScreen } from "../../features/settings/SettingsScreen";
import { MediaLab } from "../../features/lab/MediaLab";
import { TopNav } from "./TopNav";

export function AppShell() {
  const { view, dialog } = useAppStore();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [view.kind, view.kind === "room" ? view.roomId : null]);

  const page =
    view.kind === "home" ? (
      <HomeScreen />
    ) : view.kind === "rooms" ? (
      <MyRoomsScreen tab={view.tab} />
    ) : view.kind === "settings" ? (
      <SettingsScreen section={view.section} />
    ) : view.kind === "lab" ? (
      <MediaLab />
    ) : (
      <RoomScreen roomId={view.roomId} />
    );

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[90] focus:rounded-md focus:border focus:border-line focus:bg-surface-2 focus:px-3 focus:py-2 focus:text-[12px] focus:text-ink"
      >
        Skip to main content
      </a>

      {view.kind === "room" ? null : <TopNav />}

      <main
        id="main-content"
        aria-label="Workspace"
        data-dialog-open={dialog != null ? "true" : undefined}
        className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
      >
        {view.kind === "room" ? (
          page
        ) : (
          <div ref={scrollRef} className="h-full overflow-y-auto">
            {page}
          </div>
        )}
      </main>
    </div>
  );
}
