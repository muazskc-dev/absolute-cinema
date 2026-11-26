import type { Member, PlaybackTimeline, ProposedMedia } from "@absolute-cinema/protocol";

export type RoomLifecycleState =
  | "dormant"
  | "waking"
  | "waiting"
  | "live"
  | "reconnecting";

export interface WatchProgress {
  positionSec: number;
  durationSec: number;
}

/** What the UI shows for a room: the local record merged with live server state. */
export interface RoomSummary {
  id: string;
  name: string;
  status: RoomLifecycleState;
  participantCount: number;
  maxParticipants: 2;
  createdAt: string;
  lastActiveAt: string;
  partnerDisplayName?: string;
  lastMediaLabel?: string;
  progress?: WatchProgress;
  /** Only the device that created the room still has the raw invitation link. */
  inviteUrl: string | null;
  isHost: boolean;
  archived: boolean;
}

/** The part of a room that is persisted locally (no secrets). */
export interface StoredRoom {
  /** Where this device last was in the room's film. */
  progress?: WatchProgress;
  id: string;
  name: string;
  createdAt: string;
  lastActiveAt: string;
  isHost: boolean;
  archived: boolean;
}

/** Latest server state for a room. */
export interface RoomLive {
  members: Member[];
  timeline: PlaybackTimeline;
  media: ProposedMedia | null;
  readyBy: string[];
  mismatchedBy: string[];
  ended: boolean;
}

export type SettingsSection =
  | "general"
  | "appearance"
  | "playback"
  | "audio"
  | "subtitles"
  | "privacy"
  | "rooms"
  | "advanced"
  | "about";

export type RoomsTab = "open" | "ended" | "archived";

export type View =
  | { kind: "home" }
  | { kind: "rooms"; tab?: RoomsTab }
  | { kind: "settings"; section?: SettingsSection }
  | { kind: "lab" }
  | { kind: "room"; roomId: string };

export type DialogState =
  | null
  | { kind: "create-room" }
  | { kind: "join-room" }
  | { kind: "delete-room"; roomId: string }
  | { kind: "reset-preferences" };

export interface Preferences {
  reducedMotion: boolean;
  defaultVolume: number;
  defaultSpeed: number;
  subtitleScale: number;
  copyInvitationOnCreate: boolean;
}

export interface ChatMessage {
  id: string;
  /** "activity" lines are made locally and never sent anywhere. */
  author: "you" | "partner" | "activity";
  body: string;
  at: string;
}

export interface ToastMessage {
  id: string;
  message: string;
  kind: "info" | "error";
}

export type CreateRoomInput = { name: string };

export type JoinOutcome = { ok: true } | { ok: false; message: string };

export function isRoomActive(room: RoomSummary): boolean {
  return (
    room.status === "waking" ||
    room.status === "waiting" ||
    room.status === "live" ||
    room.status === "reconnecting"
  );
}

export function isRoomDormant(room: RoomSummary): boolean {
  return room.status === "dormant";
}
