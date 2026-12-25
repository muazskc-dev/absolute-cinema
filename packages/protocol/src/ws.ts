import { z } from "zod";

import {
  ClientMessageId,
  DisplayName,
  EpochMs,
  LIMITS,
  MediaId,
  MessageId,
  PROTOCOL_VERSION,
  PlaybackRate,
  RequestId,
  RoomId,
  Seconds,
  UserId,
  WsTicket,
} from "./common";
import { ErrorBody } from "./errors";
import { MediaDescriptor, MediaTrack, ProposedMedia } from "./media";
import { Member, Room } from "./rest";
import { PlaybackState, PlaybackTimeline } from "./timeline";

const utf8Length = (value: string) => new TextEncoder().encode(value).length;

const noData = z.strictObject({});

const clientEvent = <E extends string, D extends z.ZodType>(event: E, data: D) =>
  z.strictObject({
    v: z.literal(PROTOCOL_VERSION),
    event: z.literal(event),
    requestId: RequestId.optional(),
    data,
  });

const serverEvent = <E extends string, D extends z.ZodType>(event: E, data: D) =>
  z.strictObject({
    v: z.literal(PROTOCOL_VERSION),
    event: z.literal(event),
    requestId: RequestId.optional(),
    serverTime: EpochMs,
    data,
  });

/** Strip control characters (keeping newline and tab), then trim and bound. */
const ChatContent = z
  .string()
  .transform((text) => text.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ""))
  .pipe(z.string().trim().min(1).max(LIMITS.maxChatLength));

const graphemes = (text: string) => [...new Intl.Segmenter().segment(text)].length;
const Emoji = z
  .string()
  .min(1)
  .refine((text) => graphemes(text) <= LIMITS.maxEmojiGraphemes, "emoji too long");

const Sdp = z.string().max(LIMITS.maxSignalBytes);

/** WebRTC signaling, discriminated by the signal type. */
const Signal = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("offer"),
    payload: z.strictObject({ sdp: Sdp, type: z.literal("offer") }),
  }),
  z.strictObject({
    type: z.literal("answer"),
    payload: z.strictObject({ sdp: Sdp, type: z.literal("answer") }),
  }),
  z.strictObject({
    type: z.literal("candidate"),
    payload: z.strictObject({
      candidate: z.string().max(2048),
      sdpMid: z.string().nullable(),
      sdpMLineIndex: z.int().nonnegative().nullable(),
    }),
  }),
]);

const baseRevision = z.int().nonnegative();
const Intent = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("play"), position: Seconds.optional(), baseRevision }),
  z.strictObject({ action: z.literal("pause"), position: Seconds.optional(), baseRevision }),
  z.strictObject({ action: z.literal("seek"), position: Seconds, baseRevision }),
  z.strictObject({ action: z.literal("set_rate"), rate: PlaybackRate, baseRevision }),
]);

export const ChatMessage = z.strictObject({
  id: MessageId,
  roomId: RoomId,
  senderId: UserId,
  displayName: DisplayName,
  content: z.string(),
  createdAt: EpochMs,
  clientId: ClientMessageId.optional(),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

const VoiceState = z.strictObject({
  participants: z.array(UserId),
  enabled: z.boolean(),
});

export const ClientMessage = z.discriminatedUnion("event", [
  clientEvent("authenticate", z.strictObject({ ticket: WsTicket })),
  clientEvent("room.subscribe", z.strictObject({ roomId: RoomId })),
  clientEvent(
    "room.resume",
    z.strictObject({ roomId: RoomId, lastRevision: z.int().nonnegative() }),
  ),
  clientEvent("media.propose", MediaDescriptor),
  clientEvent(
    "media.ready",
    z.strictObject({
      mediaId: MediaId,
      ready: z.boolean(),
      durationSec: Seconds.optional(),
      tracks: z.array(MediaTrack).max(64).optional(),
    }),
  ),
  clientEvent("playback.intent", Intent),
  clientEvent(
    "playback.report",
    z.strictObject({
      position: Seconds,
      paused: z.boolean(),
      buffering: z.boolean(),
      // Drift correction nudges the local rate, so this is not limited to PLAYBACK_RATES.
      rate: z.number().positive().max(4),
      driftMs: z.number().optional(),
      atServerTime: EpochMs.optional(),
    }),
  ),
  clientEvent(
    "chat.send",
    z.strictObject({ clientId: ClientMessageId, content: ChatContent }),
  ),
  clientEvent("chat.typing", z.strictObject({ typing: z.boolean() })),
  clientEvent("chat.reaction", z.strictObject({ messageId: MessageId, emoji: Emoji })),
  clientEvent("voice.join", noData),
  clientEvent("voice.leave", noData),
  clientEvent("voice.signal", z.intersection(z.strictObject({ to: UserId }), Signal)),
  clientEvent("connection.ping", z.strictObject({ clientSent: z.number() })),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

export const ServerMessage = z.discriminatedUnion("event", [
  serverEvent(
    "auth.ok",
    z.strictObject({
      user: z.strictObject({ userId: UserId, displayName: DisplayName }),
      serverTime: EpochMs,
    }),
  ),
  serverEvent(
    "room.snapshot",
    z.strictObject({
      room: Room,
      members: z.array(Member).max(LIMITS.maxRoomMembers),
      media: ProposedMedia.nullable(),
      timeline: PlaybackTimeline,
      recentMessages: z.array(ChatMessage),
      voice: VoiceState,
    }),
  ),
  serverEvent("room.member.joined", z.strictObject({ member: Member })),
  serverEvent(
    "room.member.updated",
    z.strictObject({ userId: UserId, displayName: DisplayName }),
  ),
  serverEvent(
    "room.member.left",
    z.strictObject({ userId: UserId, reason: z.string().max(64) }),
  ),
  serverEvent("room.closed", z.strictObject({ reason: z.string().max(64) })),
  serverEvent("media.proposed", ProposedMedia),
  serverEvent(
    "media.state",
    z.strictObject({
      mediaId: MediaId,
      readyBy: z.array(UserId),
      mismatchedBy: z.array(UserId),
    }),
  ),
  serverEvent("playback.state", PlaybackState),
  serverEvent(
    "playback.report.ack",
    z.strictObject({ receivedAt: EpochMs, driftMs: z.number() }),
  ),
  serverEvent("chat.message", ChatMessage),
  serverEvent(
    "chat.typing",
    z.strictObject({ userId: UserId, typing: z.boolean(), expiresAt: EpochMs }),
  ),
  serverEvent(
    "chat.reaction",
    z.strictObject({ messageId: MessageId, userId: UserId, emoji: Emoji }),
  ),
  serverEvent("voice.state", VoiceState),
  serverEvent("voice.signal", z.intersection(z.strictObject({ from: UserId }), Signal)),
  serverEvent("voice.unavailable", z.strictObject({ reason: z.string().max(200).optional() })),
  serverEvent(
    "connection.pong",
    z.strictObject({ clientSent: z.number(), serverTime: EpochMs }),
  ),
  serverEvent("error", ErrorBody),
]);
export type ServerMessage = z.infer<typeof ServerMessage>;

export type ParseFailure =
  | "frame_too_large"
  | "invalid_json"
  | "unsupported_version"
  | "invalid_message";

export type ParseResult =
  | { ok: true; message: ClientMessage }
  | { ok: false; reason: ParseFailure; issues?: z.core.$ZodIssue[] };

/**
 * Validate one inbound text frame. Unknown versions and unknown event types are
 * rejected, never ignored.
 */
export function parseClientFrame(raw: string): ParseResult {
  if (utf8Length(raw) > LIMITS.maxFrameBytes) {
    return { ok: false, reason: "frame_too_large" };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  if (typeof json === "object" && json !== null && "v" in json && json.v !== PROTOCOL_VERSION) {
    return { ok: false, reason: "unsupported_version" };
  }
  const parsed = ClientMessage.safeParse(json);
  return parsed.success
    ? { ok: true, message: parsed.data }
    : { ok: false, reason: "invalid_message", issues: parsed.error.issues };
}
