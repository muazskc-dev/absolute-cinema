import { describe, expect, it } from "vitest";

import {
  ChatMessage,
  ClientMessage,
  ConfigResponse,
  CreateRoomRequest,
  ERROR_HTTP_STATUS,
  ErrorCode,
  LIMITS,
  MessagesQuery,
  PLAYBACK_RATES,
  PlaybackTimeline,
  RestErrorResponse,
  ServerMessage,
  clampSeek,
  driftMs,
  isAllowedRate,
  parseClientFrame,
  positionAt,
} from "../src";

const timeline: PlaybackTimeline = {
  mediaId: "md_01J",
  anchorPosition: 125.42,
  anchorServerTime: 1731600000000,
  playbackRate: 1,
  paused: false,
  revision: 43,
  controllerId: "usr_01J",
};

const frame = (event: string, data: unknown, extra: object = {}) =>
  JSON.stringify({ v: 1, event, data, ...extra });

describe("timeline math", () => {
  it("matches the worked example in docs/protocol.md", () => {
    expect(positionAt(timeline, 1731600005000)).toBeCloseTo(130.42, 6);
    expect(driftMs(130.3, 130.42)).toBeCloseTo(-120, 6);
  });

  it("holds the anchor while paused or without media", () => {
    expect(positionAt({ ...timeline, paused: true }, 1731600009000)).toBe(125.42);
    expect(positionAt({ ...timeline, mediaId: null }, 1731600009000)).toBe(125.42);
  });

  it("scales by rate and never goes below zero", () => {
    expect(positionAt({ ...timeline, playbackRate: 2 }, 1731600005000)).toBeCloseTo(135.42, 6);
    expect(positionAt({ ...timeline, anchorPosition: 1 }, 1731599990000)).toBe(0);
  });

  it("clamps seeks, with and without a known duration", () => {
    expect(clampSeek(-5, 100)).toBe(0);
    expect(clampSeek(500, 100)).toBe(100);
    expect(clampSeek(500, null)).toBe(500);
    expect(clampSeek(-5, null)).toBe(0);
  });

  it("allows exactly the documented rates", () => {
    for (const rate of PLAYBACK_RATES) expect(isAllowedRate(rate)).toBe(true);
    for (const rate of [0, 0.1, 1.1, 2.5, Number.NaN]) expect(isAllowedRate(rate)).toBe(false);
  });
});

describe("playback.intent", () => {
  const intent = (data: object) => ClientMessage.safeParse(JSON.parse(frame("playback.intent", data)));

  it("accepts each action with its required fields", () => {
    expect(intent({ action: "play", baseRevision: 7 }).success).toBe(true);
    expect(intent({ action: "pause", position: 12, baseRevision: 7 }).success).toBe(true);
    expect(intent({ action: "seek", position: 30, baseRevision: 7 }).success).toBe(true);
    expect(intent({ action: "set_rate", rate: 1.25, baseRevision: 7 }).success).toBe(true);
  });

  it("rejects missing fields, bad rates, negative positions and stray keys", () => {
    expect(intent({ action: "seek", baseRevision: 7 }).success).toBe(false);
    expect(intent({ action: "set_rate", baseRevision: 7 }).success).toBe(false);
    expect(intent({ action: "set_rate", rate: 3, baseRevision: 7 }).success).toBe(false);
    expect(intent({ action: "seek", position: -1, baseRevision: 7 }).success).toBe(false);
    expect(intent({ action: "play", baseRevision: -1 }).success).toBe(false);
    expect(intent({ action: "play", rate: 1, baseRevision: 7 }).success).toBe(false);
    expect(intent({ action: "rewind", baseRevision: 7 }).success).toBe(false);
  });
});

describe("chat", () => {
  const send = (content: string) =>
    ClientMessage.safeParse(JSON.parse(frame("chat.send", { clientId: "local_01J", content })));

  it("strips control characters and trims", () => {
    const result = send("  hi\u0000 there\u0007\n ");
    expect(result.success && result.data.event === "chat.send" && result.data.data.content).toBe(
      "hi there",
    );
  });

  it("rejects empty and over-long messages", () => {
    expect(send("   ").success).toBe(false);
    expect(send("\u0000\u0001").success).toBe(false);
    expect(send("a".repeat(LIMITS.maxChatLength)).success).toBe(true);
    expect(send("a".repeat(LIMITS.maxChatLength + 1)).success).toBe(false);
  });

  it("limits reactions to 8 graphemes, not code units", () => {
    const react = (emoji: string) =>
      ClientMessage.safeParse(JSON.parse(frame("chat.reaction", { messageId: "msg_01J", emoji }))).success;
    expect(react("👍")).toBe(true);
    expect(react("👨‍👩‍👧‍👦")).toBe(true);
    expect(react("👍".repeat(8))).toBe(true);
    expect(react("👍".repeat(9))).toBe(false);
    expect(react("")).toBe(false);
  });
});

describe("voice signaling", () => {
  const signal = (data: object) =>
    ClientMessage.safeParse(JSON.parse(frame("voice.signal", data))).success;

  it("validates payloads per signal type", () => {
    expect(signal({ to: "usr_b", type: "offer", payload: { sdp: "v=0", type: "offer" } })).toBe(true);
    expect(
      signal({
        to: "usr_b",
        type: "candidate",
        payload: { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 },
      }),
    ).toBe(true);
    expect(signal({ to: "usr_b", type: "offer", payload: { sdp: "v=0", type: "answer" } })).toBe(false);
    expect(signal({ to: "usr_b", type: "bogus", payload: {} })).toBe(false);
  });

  it("rejects SDP over 32 KiB", () => {
    const sdp = "a".repeat(LIMITS.maxSignalBytes + 1);
    expect(signal({ to: "usr_b", type: "offer", payload: { sdp, type: "offer" } })).toBe(false);
  });
});

describe("frames", () => {
  it("accepts a valid frame", () => {
    const result = parseClientFrame(frame("authenticate", { ticket: "wst_abc" }));
    expect(result.ok).toBe(true);
  });

  it("rejects oversized, malformed, wrong-version and unknown-event frames", () => {
    const big = frame("chat.send", { clientId: "local_1", content: "a".repeat(LIMITS.maxFrameBytes) });
    expect(parseClientFrame(big)).toMatchObject({ ok: false, reason: "frame_too_large" });
    expect(parseClientFrame("{nope")).toMatchObject({ ok: false, reason: "invalid_json" });
    expect(parseClientFrame(JSON.stringify({ v: 2, event: "authenticate", data: {} }))).toMatchObject({
      ok: false,
      reason: "unsupported_version",
    });
    expect(parseClientFrame(frame("room.explode", {}))).toMatchObject({
      ok: false,
      reason: "invalid_message",
    });
    expect(parseClientFrame("[]")).toMatchObject({ ok: false, reason: "invalid_message" });
  });

  it("measures the frame limit in bytes", () => {
    // 3 bytes per character: under the character count, over the byte limit.
    const content = "€".repeat(Math.ceil(LIMITS.maxFrameBytes / 3));
    expect(parseClientFrame(frame("chat.send", { clientId: "local_1", content }))).toMatchObject({
      reason: "frame_too_large",
    });
  });
});

describe("server messages from docs/protocol.md", () => {
  it("accepts the playback.state broadcast", () => {
    const message = {
      v: 1,
      event: "playback.state",
      serverTime: 1731600000123,
      data: { ...timeline, anchorServerTime: 1731600000123, reason: "intent" },
    };
    expect(ServerMessage.safeParse(message).success).toBe(true);
    expect(ServerMessage.safeParse({ ...message, data: { ...message.data, reason: "nope" } }).success).toBe(false);
  });

  it("accepts the error event and the chat.message example", () => {
    expect(
      ServerMessage.safeParse({
        v: 1,
        event: "error",
        serverTime: 1731600000123,
        data: {
          code: "stale_revision",
          message: "The timeline moved. Apply the latest state.",
          retryable: false,
          details: { currentRevision: 43 },
        },
      }).success,
    ).toBe(true);
    expect(
      ChatMessage.safeParse({
        id: "msg_01J",
        roomId: "rm_01J",
        senderId: "usr_01J",
        displayName: "Ada",
        content: "Ready when you are",
        createdAt: 1731600060000,
        clientId: "local_01J",
      }).success,
    ).toBe(true);
  });

  it("rejects unknown events and extra keys", () => {
    expect(ServerMessage.safeParse({ v: 1, event: "nope", serverTime: 1, data: {} }).success).toBe(false);
    expect(
      ServerMessage.safeParse({ v: 1, event: "connection.pong", serverTime: 1, data: { clientSent: 1, serverTime: 2, x: 1 } })
        .success,
    ).toBe(false);
  });
});

describe("REST", () => {
  it("applies room defaults", () => {
    const parsed = CreateRoomRequest.parse({ name: "  Friday night " });
    expect(parsed).toEqual({ name: "Friday night", keepInSync: true, media: null });
  });

  it("bounds the message page size", () => {
    expect(MessagesQuery.parse({}).limit).toBe(50);
    expect(MessagesQuery.parse({ limit: "20" }).limit).toBe(20);
    expect(MessagesQuery.safeParse({ limit: "51" }).success).toBe(false);
    expect(MessagesQuery.safeParse({ limit: "0" }).success).toBe(false);
  });

  it("maps every REST error code to its documented HTTP status", () => {
    expect(ERROR_HTTP_STATUS).toEqual({
      invalid_body: 400,
      unauthenticated: 401,
      forbidden: 403,
      room_not_found: 404,
      room_full: 409,
      invalid_invite: 409,
      room_ended: 410,
      rate_limited: 429,
      internal: 500,
    });
    expect(ErrorCode.safeParse("stale_revision").success).toBe(true);
    expect(
      RestErrorResponse.parse({
        error: { code: "room_full", message: "This room already has two members.", retryable: false },
      }).error.details,
    ).toEqual({});
  });

  it("pins the public config to protocol version 1 and two members", () => {
    const config = {
      protocolVersion: 1,
      maxRoomMembers: 2,
      features: { voice: true, youtube: false, websiteAdapters: false },
      turnRealm: "turn.example.com",
    };
    expect(ConfigResponse.safeParse(config).success).toBe(true);
    expect(ConfigResponse.safeParse({ ...config, maxRoomMembers: 3 }).success).toBe(false);
  });
});
