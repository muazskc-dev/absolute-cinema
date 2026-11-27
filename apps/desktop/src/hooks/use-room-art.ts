import { useEffect, useRef, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";

import { isTauriRuntime, mpv } from "../lib/mpv";
import { useAppStore } from "../stores/app-store";
import type { MpvBridge } from "./use-mpv-bridge";

const CAPTURE_EVERY_MS = 60_000;

const cache = new Map<string, string | null>();
const listeners = new Set<() => void>();
const deleted = new Set<string>();
let pending: Promise<unknown> = Promise.resolve();

function publish(roomId: string, url: string | null) {
  cache.set(roomId, url);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

let stopping: Promise<unknown> = Promise.resolve();

/** Resolves once a closing watch screen has finished with the player. */
export const playerStopped = (): Promise<unknown> => stopping;

export function stopPlayerAfterCapture() {
  // The queue is read only after every cleanup has run, so the frame taken on
  // the way out still has an engine.
  stopping = Promise.resolve()
    .then(() => pending)
    .then(() => mpv.stop())
    .catch(() => undefined);
}

export function deleteRoomArt(roomId: string) {
  if (!isTauriRuntime()) return;
  deleted.add(roomId);
  publish(roomId, null);
  // After any capture in flight, so it cannot write the file back.
  pending = pending.then(() => invoke("room_art_delete", { roomId }).catch(() => undefined));
}

/** The room's last captured frame as a data URL, or null. */
export function useRoomArt(roomId: string): string | null {
  useEffect(() => {
    if (!isTauriRuntime() || cache.has(roomId)) return;
    cache.set(roomId, null);
    invoke<string | null>("room_art_read", { roomId })
      .then((url) => {
        if (url && cache.get(roomId) === null && !deleted.has(roomId)) publish(roomId, url);
      })
      .catch(() => undefined);
  }, [roomId]);
  return useSyncExternalStore(subscribe, () => cache.get(roomId) ?? null);
}

/** Saves a frame and the watch position: on pause, every minute, and on leaving. */
export function useCaptureRoomArt(roomId: string, bridge: MpvBridge, inSync: boolean): void {
  const { saveProgress } = useAppStore();
  const { snapshot } = bridge;
  const latest = useRef({ snapshot, inSync });
  latest.current = { snapshot, inSync };

  const capture = useRef(() => {});
  capture.current = () => {
    const { snapshot: s, inSync: synced } = latest.current;
    const { position, duration } = s;
    // Audio has no frame; an unsynced file may not be this room's film.
    if (!synced || !s.video?.width || deleted.has(roomId)) return;
    if (position == null || duration == null || position <= 1) return;
    pending = pending.then(() =>
      invoke<string>("room_art_capture", { roomId })
        .then((url) => {
          if (deleted.has(roomId)) return;
          publish(roomId, url);
          saveProgress(roomId, { positionSec: position, durationSec: duration });
        })
        .catch(() => undefined),
    );
  };

  useEffect(() => {
    deleted.delete(roomId);
    return () => capture.current();
  }, [roomId]);

  useEffect(() => {
    if (!inSync) return;
    if (snapshot.paused) {
      capture.current();
      return;
    }
    const id = window.setInterval(() => capture.current(), CAPTURE_EVERY_MS);
    return () => window.clearInterval(id);
  }, [inSync, snapshot.paused]);
}
