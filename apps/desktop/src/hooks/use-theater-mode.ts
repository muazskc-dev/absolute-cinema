import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { useAppStore } from "../stores/app-store";

/** App-window fullscreen for watching. Leaving the room always leaves it. */
export function useTheaterMode(): { theater: boolean; toggle: () => void; exit: () => void } {
  const { pushToast } = useAppStore();
  const [theater, setTheater] = useState(false);
  const wanted = useRef(false);

  const set = useCallback(
    async (next: boolean) => {
      wanted.current = next;
      try {
        await getCurrentWindow().setFullscreen(next);
        setTheater(next);
        // The room can close while the window is still entering fullscreen.
        if (next && !wanted.current) await getCurrentWindow().setFullscreen(false);
      } catch {
        wanted.current = false;
        setTheater(false);
        if (next) pushToast("Could not enter fullscreen.", "error");
      }
    },
    [pushToast],
  );

  const toggle = useCallback(() => void set(!wanted.current), [set]);
  const exit = useCallback(() => {
    if (wanted.current) void set(false);
  }, [set]);

  useEffect(
    () => () => {
      if (!wanted.current) return;
      wanted.current = false;
      void getCurrentWindow().setFullscreen(false).catch(() => {});
    },
    [],
  );

  return { theater, toggle, exit };
}
