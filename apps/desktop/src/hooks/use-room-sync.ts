import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { clampSeek, positionAt } from "@absolute-cinema/protocol";

import { isTauriRuntime, mpv } from "../lib/mpv";
import type { LocalMediaDescriptor } from "../stores/app-store";
import { useAppStore } from "../stores/app-store";
import type { MpvBridge } from "./use-mpv-bridge";

const TICK_MS = 250;
const REPORT_MS = 1000;
const SEEK_COOLDOWN_MS = 1500;
const PLAYING_TOLERANCE_S = 0.4;
const PAUSED_TOLERANCE_S = 0.05;

interface Fingerprint {
  name: string;
  sizeBytes: number;
  fingerprint: string;
}

const isUrl = (path: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(path);

export interface RoomSync {
  /** The bridge with transport controls routed through the room's timeline. */
  bridge: MpvBridge;
  /** The partner (or you) proposed media this machine has not loaded yet. */
  needsFile: string | null;
  /** The loaded file is not the room's media. */
  mismatch: string | null;
  /** Both seats hold the same file. */
  inSync: boolean;
  adoptMyFile: () => void;
}

/**
 * Binds one room's server timeline to the local mpv instance: same-file
 * handshake, transport intents out, timeline reconciliation and drift reports in.
 */
export function useRoomSync(roomId: string, bridge: MpvBridge): RoomSync {
  const { live, connection, syncSend, serverNow } = useAppStore();
  const state = live[roomId];
  const timeline = state?.timeline;
  const media = state?.media ?? null;
  const snapshot = bridge.snapshot;

  const [local, setLocal] = useState<LocalMediaDescriptor | null>(null);

  // Describe the loaded local file once its duration is known.
  const { path, duration } = snapshot;
  useEffect(() => {
    if (!path || duration == null || isUrl(path) || !isTauriRuntime()) {
      setLocal(null);
      return;
    }
    let cancelled = false;
    invoke<Fingerprint>("media_fingerprint", { path })
      .then((fp) => {
        if (!cancelled) setLocal({ kind: "local", ...fp, durationSec: duration });
      })
      .catch(() => {
        if (!cancelled) setLocal(null);
      });
    return () => {
      cancelled = true;
    };
  }, [path, duration]);

  const matches =
    local != null &&
    media?.kind === "local" &&
    media.fingerprint === local.fingerprint &&
    media.sizeBytes === local.sizeBytes;
  const active = connection === "open" && matches && timeline?.mediaId === media?.mediaId;

  // Propose the first file into an empty room.
  const proposed = useRef<string | null>(null);
  useEffect(() => {
    if (!local || !state || media || connection !== "open") return;
    if (proposed.current === local.fingerprint) return;
    proposed.current = local.fingerprint;
    syncSend("media.propose", local);
  }, [connection, local, media, state, syncSend]);

  // Tell the room whether this machine holds the proposed file.
  const readyKey = useRef("");
  useEffect(() => {
    if (connection !== "open") readyKey.current = "";
    if (!media || !local || connection !== "open") return;
    const key = `${media.mediaId}:${matches}`;
    if (readyKey.current === key) return;
    readyKey.current = key;
    syncSend("media.ready", {
      mediaId: media.mediaId,
      ready: matches,
      durationSec: local.durationSec,
    });
  }, [connection, local, matches, media, syncSend]);

  // Everything below runs on timers, so read the latest values through refs.
  const latest = useRef({ timeline, snapshot, active });
  latest.current = { timeline, snapshot, active };
  const snapshotAt = useRef(0);
  useEffect(() => {
    snapshotAt.current = performance.now();
  }, [snapshot]);

  const localPosition = useCallback((): number => {
    const s = latest.current.snapshot;
    if (s.position == null) return 0;
    return s.paused ? s.position : s.position + ((performance.now() - snapshotAt.current) / 1000) * s.speed;
  }, []);

  // Pull mpv toward the shared timeline.
  useEffect(() => {
    if (!active) return;
    let lastSeek = 0;
    const tick = () => {
      const { timeline: tl, snapshot: s } = latest.current;
      if (!tl?.mediaId || !s.running || !s.path) return;
      const now = serverNow();
      const wantPaused = tl.paused || now < tl.anchorServerTime;
      const target = positionAt(tl, Math.max(now, tl.anchorServerTime));
      const ignore = () => undefined;

      if (Math.abs(s.speed - tl.playbackRate) > 0.001) void mpv.setSpeed(tl.playbackRate).catch(ignore);
      if (s.paused !== wantPaused) void (wantPaused ? mpv.pause() : mpv.play()).catch(ignore);

      const tolerance = wantPaused ? PAUSED_TOLERANCE_S : PLAYING_TOLERANCE_S;
      if (
        Math.abs(localPosition() - target) > tolerance &&
        !s.seeking &&
        performance.now() - lastSeek > SEEK_COOLDOWN_MS
      ) {
        lastSeek = performance.now();
        void mpv.seek(target).catch(ignore);
      }
    };
    tick();
    const id = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(id);
  }, [active, localPosition, serverNow]);

  // Report position and buffering so the server can measure drift.
  const report = useCallback(() => {
    const s = latest.current.snapshot;
    if (!latest.current.active || !s.running) return;
    syncSend("playback.report", {
      position: localPosition(),
      paused: s.paused,
      buffering: s.buffering,
      rate: s.speed,
    });
  }, [localPosition, syncSend]);

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(report, REPORT_MS);
    return () => window.clearInterval(id);
  }, [active, report]);

  const buffering = snapshot.buffering;
  useEffect(() => {
    report();
  }, [buffering, report]);

  // Transport controls become intents; the server's state drives mpv.
  const intent = useCallback(
    (body: Record<string, unknown>) => {
      const tl = latest.current.timeline;
      if (!tl) return;
      const requestId = `c_${crypto.randomUUID().replaceAll("-", "")}`;
      syncSend("playback.intent", { ...body, baseRevision: tl.revision }, requestId);
    },
    [syncSend],
  );

  const synced = useMemo<MpvBridge>(() => {
    const duration = snapshot.duration;
    return {
      ...bridge,
      togglePause: async () => {
        const tl = latest.current.timeline;
        if (!tl) return;
        intent({ action: tl.paused ? "play" : "pause", position: localPosition() });
      },
      seekBy: async (delta: number) =>
        intent({ action: "seek", position: clampSeek(localPosition() + delta, duration) }),
      seekTo: async (position: number) =>
        intent({ action: "seek", position: clampSeek(position, duration) }),
      changeRate: async (rate: number) => intent({ action: "set_rate", rate }),
    };
  }, [bridge, intent, localPosition, snapshot.duration]);

  const needsFile = media && !local && media.kind === "local" ? media.name : null;
  const mismatch = media && local && !matches && media.kind === "local" ? media.name : null;

  const adoptMyFile = useCallback(() => {
    if (local) syncSend("media.propose", local);
  }, [local, syncSend]);

  return { bridge: synced, needsFile, mismatch, inSync: active, adoptMyFile };
}
