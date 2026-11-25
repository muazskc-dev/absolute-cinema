import { z } from "zod";

export const PROTOCOL_VERSION = 1 as const;

export const LIMITS = {
  maxFrameBytes: 64 * 1024,
  maxSignalBytes: 32 * 1024,
  maxChatLength: 2000,
  maxDisplayName: 40,
  maxRoomName: 80,
  maxMessagesPerPage: 50,
  maxEmojiGraphemes: 8,
  maxRoomMembers: 2,
} as const;

/** WebSocket close codes the server uses. */
export const WS_CLOSE = { unauthenticated: 4401, rateLimited: 4408 } as const;

/** The only rates a `playback.intent` may request and a timeline may hold. */
export const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export function isAllowedRate(rate: number): boolean {
  return (PLAYBACK_RATES as readonly number[]).includes(rate);
}

const prefixed = (prefix: string) =>
  z
    .string()
    .max(64)
    .regex(new RegExp(`^${prefix}_[0-9A-Za-z]+$`), `expected ${prefix}_… id`);

export const UserId = prefixed("usr");
export const RoomId = prefixed("rm");
export const MessageId = prefixed("msg");
export const MediaId = prefixed("md");
export const InviteToken = prefixed("inv");
export const WsTicket = prefixed("wst");
export const DeviceToken = prefixed("acd");
/** Client-chosen idempotency / correlation id. */
export const RequestId = prefixed("c");
/** Client-chosen id for an optimistic chat bubble. */
export const ClientMessageId = prefixed("local");

/** Epoch milliseconds (WebSocket timestamps). */
export const EpochMs = z.int().nonnegative();
/** ISO-8601 string (REST timestamps). */
export const IsoTime = z.iso.datetime();

/** Seconds into the media. */
export const Seconds = z.number().nonnegative();

export const PlaybackRate = z
  .number()
  .refine(isAllowedRate, "rate is not one of the allowed playback rates");

export const DisplayName = z.string().trim().min(1).max(LIMITS.maxDisplayName);
