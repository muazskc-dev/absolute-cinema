import { useEffect, useState } from "react";

// The native video host sits above the webview, so anything the UI draws over
// the video area is hidden behind it. These are the app's overlay surfaces:
// modal dialogs, popovers, context menus, and the open chat drawer.
const OVERLAY_SELECTOR =
  '[role="dialog"], [role="menu"], aside[aria-hidden="false"]';

/** True while any overlay surface is mounted. */
export function useOverlayOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      setOpen(document.querySelector(OVERLAY_SELECTOR) !== null);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    check();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["role", "aria-hidden"],
    });
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return open;
}
