import { z } from "zod";

import {
  DeviceToken,
  DisplayName,
  InviteToken,
  IsoTime,
  LIMITS,
  MessageId,
  PROTOCOL_VERSION,
  RoomId,
  UserId,
  WsTicket,
} from "./common";
import { MediaDescriptor, ProposedMedia } from "./media";
import { PlaybackTimeline } from "./timeline";

export const RoomStatus = z.enum(["waiting", "active", "ended"]);
export const MemberRole = z.enum(["host", "guest"]);

export const Member = z.strictObject({
  userId: UserId,
  displayName: DisplayName,
  role: MemberRole,
});
export type Member = z.infer<typeof Member>;

export const Room = z.strictObject({
  id: RoomId,
  name: z.string().min(1).max(LIMITS.maxRoomName),
  status: RoomStatus,
  hostId: UserId,
  keepInSync: z.boolean(),
  createdAt: IsoTime,
  expiresAt: IsoTime,
  members: z.array(Member).max(LIMITS.maxRoomMembers),
});
export type Room = z.infer<typeof Room>;

// POST /auth/guest
export const GuestRequest = z.strictObject({ displayName: DisplayName });
export const GuestResponse = z.strictObject({
  userId: UserId,
  displayName: DisplayName,
  deviceToken: DeviceToken,
  createdAt: IsoTime,
});

// POST /me/name
export const RenameRequest = z.strictObject({ displayName: DisplayName });
export const RenameResponse = z.strictObject({ userId: UserId, displayName: DisplayName });

// POST /auth/ws-ticket
export const WsTicketResponse = z.strictObject({
  ticket: WsTicket,
  expiresAt: IsoTime,
});

// POST /rooms
export const CreateRoomRequest = z.strictObject({
  name: z.string().trim().min(1).max(LIMITS.maxRoomName),
  keepInSync: z.boolean().default(true),
  media: MediaDescriptor.nullable().default(null),
});
export const CreateRoomResponse = z.strictObject({
  room: Room,
  inviteToken: InviteToken,
  inviteUrl: z.string().startsWith("absolute-cinema://join?"),
});

// POST /rooms/:id/join
export const JoinRoomRequest = z.strictObject({ inviteToken: InviteToken });

// GET /rooms/:id (also the response of join)
export const RoomDetailResponse = z.strictObject({
  room: Room,
  media: ProposedMedia.nullable(),
  timeline: PlaybackTimeline,
});

// GET /rooms/:id/messages
export const MessagesQuery = z.strictObject({
  before: MessageId.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(LIMITS.maxMessagesPerPage)
    .default(LIMITS.maxMessagesPerPage),
});
export const RestChatMessage = z.strictObject({
  id: MessageId,
  senderId: UserId,
  displayName: DisplayName,
  content: z.string(),
  createdAt: IsoTime,
});
export const MessagesResponse = z.strictObject({
  messages: z.array(RestChatMessage).max(LIMITS.maxMessagesPerPage),
  nextBefore: MessageId.nullable(),
});

// GET /voice/ice
export const IceResponse = z.strictObject({
  stunUrls: z.array(z.string()),
  turn: z.strictObject({
    urls: z.array(z.string()),
    username: z.string(),
    credential: z.string(),
    expiresAt: IsoTime,
  }),
});

// GET /health
export const HealthResponse = z.strictObject({
  status: z.enum(["ok", "error"]),
  version: z.string(),
  time: IsoTime,
  db: z.enum(["ok", "error"]),
});

// GET /config
export const ConfigResponse = z.strictObject({
  protocolVersion: z.literal(PROTOCOL_VERSION),
  maxRoomMembers: z.literal(LIMITS.maxRoomMembers),
  features: z.strictObject({
    voice: z.boolean(),
    youtube: z.boolean(),
    websiteAdapters: z.boolean(),
  }),
  turnRealm: z.string(),
});
