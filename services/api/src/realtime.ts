import {
  LIMITS,
  PROTOCOL_VERSION,
  WS_CLOSE,
  driftMs,
  parseClientFrame,
  type ClientMessage,
  type PlaybackTimeline,
  type ProposedMedia,
} from "@absolute-cinema/protocol";
import type { WebSocket } from "@fastify/websocket";
import type { FastifyBaseLogger } from "fastify";

import type { Config } from "./config";
import type { Db } from "./db";
import { AppError, forbidden, roomEnded, roomNotFound, unauthenticated } from "./errors";
import { hashSecret, newMediaId, unwire, wire } from "./ids";
import { readTimeline, roomView } from "./room-view";
import { applyIntent, expectedPosition } from "./timeline";

const OPEN = 1;
const IDEMPOTENCY_MS = 30_000;
const BUFFER_PAUSE_GAP_MS = 15_000;
const RESUME_LEAD_MS = 400;
const TYPING_TTL_MS = 4_000;
const PERSIST_DEBOUNCE_MS = 500;
const MAX_RATE_VIOLATIONS = 10;

/** [max events, window ms] per user; see docs/protocol.md section 9. */
const WS_RATE: Record<string, [number, number]> = {
  "playback.intent": [10, 2_000],
  "playback.report": [2, 1_000],
  "chat.send": [10, 10_000],
  "chat.typing": [1, 2_000],
  "voice.signal": [50, 10_000],
};

type Session = {
  socket: WebSocket;
  userUuid?: string;
  userId?: string;
  displayName?: string;
  room?: Runtime;
  badJson: number;
  violations: number;
  hits: Map<string, number[]>;
  queue: Promise<void>;
  authTimer?: NodeJS.Timeout;
};

type Runtime = {
  uuid: string;
  keepInSync: boolean;
  timeline: PlaybackTimeline;
  media: ProposedMedia | null;
  durationSec: number | null;
  members: Map<string, string>;
  ready: Set<string>;
  mismatched: Set<string>;
  voice: Set<string>;
  sessions: Set<Session>;
  seen: Map<string, { at: number; event: string; data: unknown }>;
  buffering: { userId: string; revision: number } | null;
  lastBufferPauseAt: number;
  persistTimer?: NodeJS.Timeout;
};

const frame = (event: string, data: unknown, requestId?: string) =>
  JSON.stringify({
    v: PROTOCOL_VERSION,
    event,
    ...(requestId ? { requestId } : {}),
    serverTime: Date.now(),
    data,
  });

const send = (s: Session, event: string, data: unknown, requestId?: string) => {
  if (s.socket.readyState === OPEN) s.socket.send(frame(event, data, requestId));
};

const sendError = (s: Session, error: AppError, requestId?: string) =>
  send(s, "error", error.body(), requestId);

const rateLimited = (retryAfterMs: number) =>
  new AppError("rate_limited", "Slow down.", { retryAfterMs }, true);

export class Hub {
  private rooms = new Map<string, Promise<Runtime>>();
  private sockets = new Set<Session>();

  constructor(
    private db: Db,
    private config: Config,
    private log: FastifyBaseLogger,
  ) {}

  // ---- connection lifecycle ------------------------------------------------

  connect(socket: WebSocket): void {
    const s: Session = {
      socket,
      badJson: 0,
      violations: 0,
      hits: new Map(),
      queue: Promise.resolve(),
    };
    this.sockets.add(s);
    s.authTimer = setTimeout(() => {
      if (!s.userUuid) socket.close(WS_CLOSE.unauthenticated, "authentication timeout");
    }, 5_000);
    socket.on("message", (raw: Buffer) => {
      const text = raw.toString("utf8");
      s.queue = s.queue.then(() => this.onFrame(s, text));
    });
    socket.on("close", () => {
      clearTimeout(s.authTimer);
      this.sockets.delete(s);
      void this.detach(s);
    });
    socket.on("error", (error: Error) => this.log.warn({ err: error }, "ws error"));
  }

  async shutdown(): Promise<void> {
    for (const s of this.sockets) s.socket.close(1001, "server shutting down");
    await Promise.all([...this.rooms.values()].map(async (p) => this.flush(await p)));
  }

  // ---- called by REST routes ----------------------------------------------

  /** Latest timeline: live memory when the room is loaded, else the stored snapshot. */
  async state(roomUuid: string) {
    const live = this.rooms.get(roomUuid);
    if (live) {
      const rt = await live;
      return { timeline: rt.timeline, media: rt.media };
    }
    return readTimeline(this.db, roomUuid);
  }

  async memberJoined(roomUuid: string, userUuid: string, displayName: string): Promise<void> {
    const rt = await this.rooms.get(roomUuid);
    if (!rt) return;
    const userId = wire("usr", userUuid);
    rt.members.set(userId, displayName);
    this.broadcast(rt, "room.member.joined", {
      member: { userId, displayName, role: "guest" },
    });
  }

  /** Tell every loaded room the user is in, and keep their open sockets labelled. */
  async renamed(userUuid: string, displayName: string): Promise<void> {
    const userId = wire("usr", userUuid);
    for (const s of this.sockets) if (s.userUuid === userUuid) s.displayName = displayName;
    for (const loading of [...this.rooms.values()]) {
      const rt = await loading;
      if (!rt.members.has(userId)) continue;
      rt.members.set(userId, displayName);
      this.broadcast(rt, "room.member.updated", { userId, displayName });
    }
  }

  async memberLeft(roomUuid: string, userUuid: string, reason: string): Promise<void> {
    const rt = await this.rooms.get(roomUuid);
    if (!rt) return;
    const userId = wire("usr", userUuid);
    this.broadcast(rt, "room.member.left", { userId, reason });
    rt.members.delete(userId);
    rt.ready.delete(userId);
    rt.mismatched.delete(userId);
    this.leaveVoice(rt, userId);
    for (const s of [...rt.sessions]) if (s.userId === userId) await this.detach(s);
  }

  async roomClosed(roomUuid: string, reason: string): Promise<void> {
    const rt = await this.rooms.get(roomUuid);
    if (!rt) return;
    this.broadcast(rt, "room.closed", { reason });
    for (const s of [...rt.sessions]) {
      await this.detach(s);
      s.socket.close(1000, "room closed");
    }
  }

  // ---- dispatch -------------------------------------------------------------

  private async onFrame(s: Session, raw: string): Promise<void> {
    const parsed = parseClientFrame(raw);
    if (!parsed.ok) {
      if (parsed.reason === "frame_too_large") return void s.socket.close(1009, "frame too large");
      if (parsed.reason === "invalid_json" && ++s.badJson >= 3) {
        return void s.socket.close(1008, "too many invalid frames");
      }
      return sendError(s, new AppError("invalid_body", `Invalid frame: ${parsed.reason}.`));
    }
    const msg = parsed.message;
    try {
      if (msg.event === "authenticate") return await this.authenticate(s, msg);
      if (!s.userUuid) {
        sendError(s, unauthenticated(), msg.requestId);
        return void s.socket.close(WS_CLOSE.unauthenticated, "unauthenticated");
      }
      this.throttle(s, msg.event);
      s.violations = 0;
      await this.handle(s, msg);
    } catch (error) {
      if (error instanceof AppError) {
        sendError(s, error, msg.requestId);
        if (error.code === "rate_limited" && ++s.violations >= MAX_RATE_VIOLATIONS) {
          s.socket.close(WS_CLOSE.rateLimited, "rate limited");
        }
      } else {
        this.log.error({ err: error, event: msg.event }, "ws handler failed");
        sendError(s, new AppError("internal", "Internal error."), msg.requestId);
      }
    }
  }

  private throttle(s: Session, event: string): void {
    const limit = WS_RATE[event];
    if (!limit) return;
    const now = Date.now();
    const hits = (s.hits.get(event) ?? []).filter((t) => now - t < limit[1]);
    if (hits.length >= limit[0]) {
      s.hits.set(event, hits);
      throw rateLimited(limit[1] - (now - hits[0]!));
    }
    hits.push(now);
    s.hits.set(event, hits);
  }

  private async authenticate(
    s: Session,
    msg: Extract<ClientMessage, { event: "authenticate" }>,
  ): Promise<void> {
    if (s.userUuid) throw new AppError("invalid_body", "Already authenticated.");
    const row = (
      await this.db.query(
        `with t as (
           update ws_tickets set consumed_at = now()
           where ticket_hash = $1 and consumed_at is null and expires_at > now()
           returning user_id)
         select u.id, u.display_name from users u join t on t.user_id = u.id`,
        [hashSecret(msg.data.ticket)],
      )
    ).rows[0];
    if (!row) {
      sendError(s, unauthenticated(), msg.requestId);
      return void s.socket.close(WS_CLOSE.unauthenticated, "invalid ticket");
    }
    clearTimeout(s.authTimer);
    s.userUuid = row.id;
    s.userId = wire("usr", row.id);
    s.displayName = row.display_name;
    send(
      s,
      "auth.ok",
      { user: { userId: s.userId, displayName: s.displayName }, serverTime: Date.now() },
      msg.requestId,
    );
  }

  private async handle(s: Session, msg: ClientMessage): Promise<void> {
    switch (msg.event) {
      case "authenticate":
        return;
      case "room.subscribe":
        return this.attach(s, msg.data.roomId);
      case "room.resume":
        return this.attach(s, msg.data.roomId);
      case "connection.ping":
        return send(
          s,
          "connection.pong",
          { clientSent: msg.data.clientSent, serverTime: Date.now() },
          msg.requestId,
        );
    }
    const rt = s.room;
    if (!rt) throw forbidden("Subscribe to a room first.");
    switch (msg.event) {
      case "media.propose":
        return this.proposeMedia(rt, s, msg.data);
      case "media.ready":
        return this.mediaReady(rt, s, msg.data);
      case "playback.intent":
        return this.intent(rt, s, msg.data, msg.requestId);
      case "playback.report":
        return this.report(rt, s, msg.data, msg.requestId);
      case "chat.send":
        return this.chatSend(rt, s, msg.data, msg.requestId);
      case "chat.typing":
        return this.broadcast(
          rt,
          "chat.typing",
          { userId: s.userId, typing: msg.data.typing, expiresAt: Date.now() + TYPING_TTL_MS },
          s,
        );
      case "chat.reaction":
        return this.react(rt, s, msg.data);
      case "voice.join":
        return this.voiceJoin(rt, s);
      case "voice.leave":
        return this.leaveVoice(rt, s.userId!);
      case "voice.signal":
        return this.voiceSignal(rt, s, msg.data);
    }
  }

  // ---- rooms ------------------------------------------------------------------

  private async attach(s: Session, roomId: string): Promise<void> {
    const uuid = unwire("rm", roomId);
    if (!uuid) throw roomNotFound();
    const row = (
      await this.db.query(
        `select host_id, status, expires_at < now() as expired,
                exists(select 1 from room_members where room_id = r.id and user_id = $2) as member
         from rooms r where r.id = $1`,
        [uuid, s.userUuid],
      )
    ).rows[0];
    if (!row) throw roomNotFound();
    if (!row.member) throw forbidden("You are not a member of this room.");
    if (row.status === "ended" || row.expired) throw roomEnded();

    await this.detach(s);
    const rt = await this.acquire(uuid);
    if (s.socket.readyState !== OPEN) return void this.release(rt);
    rt.sessions.add(s);
    s.room = rt;

    const messages = (
      await this.db.query(
        `select m.id, m.sender_id, u.display_name, m.content, m.created_at
         from chat_messages m join users u on u.id = m.sender_id
         where m.room_id = $1 order by m.created_at desc, m.id desc limit $2`,
        [uuid, LIMITS.maxMessagesPerPage],
      )
    ).rows;
    send(s, "room.snapshot", {
      room: await roomView(this.db, uuid),
      members: [...rt.members].map(([userId, displayName]) => ({
        userId,
        displayName,
        role: userId === wire("usr", row.host_id) ? "host" : "guest",
      })),
      media: rt.media,
      timeline: rt.timeline,
      recentMessages: messages.reverse().map((m) => ({
        id: wire("msg", m.id),
        roomId,
        senderId: wire("usr", m.sender_id),
        displayName: m.display_name,
        content: m.content,
        createdAt: new Date(m.created_at).getTime(),
      })),
      voice: { participants: [...rt.voice], enabled: this.config.voice.enabled },
    });
  }

  private acquire(uuid: string): Promise<Runtime> {
    let p = this.rooms.get(uuid);
    if (!p) {
      p = this.load(uuid);
      this.rooms.set(uuid, p);
      p.catch(() => this.rooms.delete(uuid));
    }
    return p;
  }

  private async load(uuid: string): Promise<Runtime> {
    const [state, room, members] = await Promise.all([
      readTimeline(this.db, uuid),
      this.db.query("select keep_in_sync from rooms where id = $1", [uuid]),
      this.db.query(
        "select u.id, u.display_name from room_members m join users u on u.id = m.user_id where m.room_id = $1",
        [uuid],
      ),
    ]);
    if (!state || !room.rows[0]) throw roomNotFound();
    return {
      uuid,
      keepInSync: room.rows[0].keep_in_sync,
      timeline: state.timeline,
      media: state.media,
      durationSec: state.media?.durationSec ?? null,
      members: new Map(members.rows.map((m) => [wire("usr", m.id), m.display_name])),
      ready: new Set(),
      mismatched: new Set(),
      voice: new Set(),
      sessions: new Set(),
      seen: new Map(),
      buffering: null,
      lastBufferPauseAt: 0,
    };
  }

  private async detach(s: Session): Promise<void> {
    const rt = s.room;
    if (!rt) return;
    s.room = undefined;
    rt.sessions.delete(s);
    if (![...rt.sessions].some((o) => o.userId === s.userId)) {
      this.leaveVoice(rt, s.userId!);
    }
    await this.release(rt);
  }

  /** Flush and unload a room nobody is connected to. */
  private async release(rt: Runtime): Promise<void> {
    if (rt.sessions.size > 0) return;
    await this.flush(rt);
    if (rt.sessions.size === 0) this.rooms.delete(rt.uuid);
  }

  private broadcast(rt: Runtime, event: string, data: unknown, except?: Session): void {
    for (const s of rt.sessions) if (s !== except) send(s, event, data);
  }

  // ---- media and playback -----------------------------------------------------

  private proposeMedia(rt: Runtime, s: Session, descriptor: ClientDescriptor): void {
    const media = { ...descriptor, mediaId: newMediaId() } as ProposedMedia;
    rt.media = media;
    rt.durationSec = descriptor.durationSec ?? null;
    rt.ready.clear();
    rt.mismatched.clear();
    rt.buffering = null;
    rt.timeline = {
      ...rt.timeline,
      mediaId: media.mediaId,
      anchorPosition: 0,
      anchorServerTime: Date.now(),
      paused: true,
      revision: rt.timeline.revision + 1,
      controllerId: s.userId!,
    };
    this.broadcast(rt, "media.proposed", media);
    this.broadcastState(rt, "initial");
    this.schedulePersist(rt);
  }

  private mediaReady(
    rt: Runtime,
    s: Session,
    data: Extract<ClientMessage, { event: "media.ready" }>["data"],
  ): void {
    if (!rt.media || rt.media.mediaId !== data.mediaId) {
      throw new AppError("invalid_body", "Unknown mediaId.");
    }
    if (data.durationSec !== undefined) rt.durationSec = data.durationSec;
    const set = data.ready ? rt.ready : rt.mismatched;
    (data.ready ? rt.mismatched : rt.ready).delete(s.userId!);
    set.add(s.userId!);
    this.broadcast(rt, "media.state", {
      mediaId: data.mediaId,
      readyBy: [...rt.ready],
      mismatchedBy: [...rt.mismatched],
    });
  }

  private intent(
    rt: Runtime,
    s: Session,
    intent: Extract<ClientMessage, { event: "playback.intent" }>["data"],
    requestId?: string,
  ): void {
    const now = Date.now();
    const key = requestId ? `${s.userId}:${requestId}` : null;
    if (key) {
      for (const [k, v] of rt.seen) if (now - v.at > IDEMPOTENCY_MS) rt.seen.delete(k);
      const prior = rt.seen.get(key);
      if (prior) return send(s, prior.event, prior.data, requestId);
    }
    const reply = (event: string, data: unknown) => {
      if (key) rt.seen.set(key, { at: now, event, data });
      send(s, event, data, requestId);
    };

    if (!rt.media || rt.members.size < LIMITS.maxRoomMembers || ![...rt.members.keys()].every((id) => rt.ready.has(id))) {
      return reply("error", forbidden("Both members must be ready.", { reason: "not_ready" }).body());
    }
    if (intent.baseRevision !== rt.timeline.revision) {
      reply(
        "error",
        new AppError("stale_revision", "The timeline moved. Apply the latest state.", {
          currentRevision: rt.timeline.revision,
        }).body(),
      );
      return send(s, "playback.state", { ...rt.timeline, reason: "recovery" });
    }
    rt.timeline = applyIntent(rt.timeline, intent, s.userId!, now, rt.durationSec);
    rt.buffering = null;
    this.broadcastState(rt, "intent");
    if (key) rt.seen.set(key, { at: now, event: "playback.state", data: { ...rt.timeline, reason: "intent" } });
    this.schedulePersist(rt);
  }

  private report(
    rt: Runtime,
    s: Session,
    r: Extract<ClientMessage, { event: "playback.report" }>["data"],
    requestId?: string,
  ): void {
    const now = Date.now();
    const tl = rt.timeline;
    send(
      s,
      "playback.report.ack",
      { receivedAt: now, driftMs: driftMs(r.position, expectedPosition(tl, now)) },
      requestId,
    );
    if (!rt.keepInSync || !tl.mediaId) return;

    if (r.buffering) {
      if (rt.buffering || tl.paused || now - rt.lastBufferPauseAt < BUFFER_PAUSE_GAP_MS) return;
      rt.timeline = {
        ...tl,
        anchorPosition: Math.min(expectedPosition(tl, now), r.position),
        anchorServerTime: now,
        paused: true,
        revision: tl.revision + 1,
      };
      rt.buffering = { userId: s.userId!, revision: rt.timeline.revision };
      rt.lastBufferPauseAt = now;
      this.broadcastState(rt, "buffering");
      this.schedulePersist(rt);
    } else if (rt.buffering && rt.buffering.userId === s.userId) {
      const pausedAt = rt.buffering.revision;
      rt.buffering = null;
      if (rt.timeline.revision !== pausedAt) return; // someone intervened meanwhile
      rt.timeline = {
        ...rt.timeline,
        anchorServerTime: now + RESUME_LEAD_MS,
        paused: false,
        revision: rt.timeline.revision + 1,
      };
      this.broadcastState(rt, "resume");
      this.schedulePersist(rt);
    }
  }

  private broadcastState(rt: Runtime, reason: string): void {
    this.broadcast(rt, "playback.state", { ...rt.timeline, reason });
  }

  // ---- chat -------------------------------------------------------------------

  private async chatSend(
    rt: Runtime,
    s: Session,
    data: Extract<ClientMessage, { event: "chat.send" }>["data"],
    requestId?: string,
  ): Promise<void> {
    const row = (
      await this.db.query(
        "insert into chat_messages (room_id, sender_id, content) values ($1, $2, $3) returning id, created_at",
        [rt.uuid, s.userUuid, data.content],
      )
    ).rows[0];
    const message = {
      id: wire("msg", row.id),
      roomId: wire("rm", rt.uuid),
      senderId: s.userId,
      displayName: s.displayName,
      content: data.content,
      createdAt: new Date(row.created_at).getTime(),
      clientId: data.clientId,
    };
    for (const o of rt.sessions) send(o, "chat.message", message, o === s ? requestId : undefined);
  }

  private async react(
    rt: Runtime,
    s: Session,
    data: Extract<ClientMessage, { event: "chat.reaction" }>["data"],
  ): Promise<void> {
    const messageUuid = unwire("msg", data.messageId);
    const found =
      messageUuid &&
      (await this.db.query("select 1 from chat_messages where id = $1 and room_id = $2", [
        messageUuid,
        rt.uuid,
      ])).rows.length > 0;
    if (!found) throw new AppError("invalid_body", "Unknown messageId.");
    // Same emoji again removes the reaction; a different one replaces it.
    const removed = await this.db.query(
      "delete from chat_reactions where message_id = $1 and user_id = $2 and emoji = $3 returning 1",
      [messageUuid, s.userUuid, data.emoji],
    );
    if (removed.rows.length === 0) {
      await this.db.query(
        `insert into chat_reactions (message_id, user_id, emoji) values ($1, $2, $3)
         on conflict (message_id, user_id) do update set emoji = excluded.emoji, created_at = now()`,
        [messageUuid, s.userUuid, data.emoji],
      );
    }
    this.broadcast(rt, "chat.reaction", { messageId: data.messageId, userId: s.userId, emoji: data.emoji });
  }

  // ---- voice signaling --------------------------------------------------------

  private voiceJoin(rt: Runtime, s: Session): void {
    if (!this.config.voice.enabled) return send(s, "voice.unavailable", { reason: "disabled" });
    rt.voice.add(s.userId!);
    this.broadcastVoice(rt);
  }

  private leaveVoice(rt: Runtime, userId: string): void {
    if (rt.voice.delete(userId)) this.broadcastVoice(rt);
  }

  private broadcastVoice(rt: Runtime): void {
    this.broadcast(rt, "voice.state", { participants: [...rt.voice], enabled: this.config.voice.enabled });
  }

  private voiceSignal(
    rt: Runtime,
    s: Session,
    data: Extract<ClientMessage, { event: "voice.signal" }>["data"],
  ): void {
    const { to, ...signal } = data;
    const peer = [...rt.sessions].find((o) => o.userId === to);
    if (!this.config.voice.enabled || !rt.voice.has(s.userId!) || !rt.voice.has(to) || !peer) {
      return send(s, "voice.unavailable", { reason: "peer not available" });
    }
    send(peer, "voice.signal", { from: s.userId, ...signal });
  }

  // ---- persistence ------------------------------------------------------------

  private schedulePersist(rt: Runtime): void {
    if (rt.persistTimer) return;
    rt.persistTimer = setTimeout(() => {
      rt.persistTimer = undefined;
      this.persist(rt).catch((err) => this.log.error({ err }, "timeline persist failed"));
    }, PERSIST_DEBOUNCE_MS);
  }

  private async flush(rt: Runtime): Promise<void> {
    if (!rt.persistTimer) return;
    clearTimeout(rt.persistTimer);
    rt.persistTimer = undefined;
    await this.persist(rt);
  }

  private async persist(rt: Runtime): Promise<void> {
    const t = rt.timeline;
    const { mediaId: _omit, ...descriptor } = rt.media ?? ({} as ProposedMedia);
    await this.db.query(
      `update room_timeline_snapshots set media_id = $2, anchor_position = $3, anchor_server_time = $4,
         playback_rate = $5, paused = $6, revision = $7, controller_id = $8, media_descriptor = $9::jsonb,
         updated_at = now() where room_id = $1`,
      [
        rt.uuid,
        t.mediaId,
        t.anchorPosition,
        t.anchorServerTime,
        t.playbackRate,
        t.paused,
        t.revision,
        t.controllerId ? unwire("usr", t.controllerId) : null,
        rt.media ? JSON.stringify(descriptor) : null,
      ],
    );
  }
}

type ClientDescriptor = Extract<ClientMessage, { event: "media.propose" }>["data"];
