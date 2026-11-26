import { useEffect, type RefObject } from "react";

import { mpv } from "../lib/mpv";
import type { MpvBridge } from "./use-mpv-bridge";
import { useOverlayOpen } from "./use-overlay-open";

/** Keeps the native video host glued to `ref` while there is video to show. */
export function useVideoHost(
  ref: RefObject<HTMLElement | null>,
  bridge: MpvBridge,
): { videoActive: boolean } {
  const { snapshot, tauri } = bridge;
  const overlayOpen = useOverlayOpen();
  // The native host only covers the video area while an embedded engine has a
  // source; otherwise whatever the page draws there stays visible.
  const videoActive =
    tauri && snapshot.running && snapshot.embedded && Boolean(snapshot.path);
  // The host sits above the webview, so it steps aside for dialogs, menus and
  // the chat drawer instead of hiding them.
  const showVideo = videoActive && !overlayOpen;

  useEffect(() => {
    if (!tauri) return;
    void mpv.embedAttach().catch(() => {});
    return () => void mpv.embedHide().catch(() => {});
  }, [tauri]);

  useEffect(() => {
    const element = ref.current;
    if (!showVideo || !element) return;
    const sync = () => {
      const rect = element.getBoundingClientRect();
      const scale = window.devicePixelRatio;
      void mpv
        .embedBounds(
          Math.round(rect.left * scale),
          Math.round(rect.top * scale),
          Math.round(rect.width * scale),
          Math.round(rect.height * scale),
        )
        .catch(() => {});
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(element);
    window.addEventListener("resize", sync);
    window.addEventListener("scroll", sync, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", sync, true);
      void mpv.embedHide().catch(() => {});
    };
  }, [ref, showVideo]);

  return { videoActive };
}
