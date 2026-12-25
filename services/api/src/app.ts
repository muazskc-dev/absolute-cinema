import { createHmac, timingSafeEqual } from "node:crypto";

import {
  ConfigResponse,
  CreateRoomRequest,
  ERROR_HTTP_STATUS,
  GuestRequest,
  RenameRequest,
  JoinRoomRequest,
  LIMITS,
  MessagesQuery,
  PROTOCOL_VERSION,
} from "@absolute-cinema/protocol";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyRequest } from "fastify";
import { ZodError } from "zod";

import type { Config } from "./config";
import type { Db, Queryable } from "./db";
import { AppError, forbidden, roomEnded, roomNotFound, unauthenticated } from "./errors";
import { hashSecret, iso, newMediaId, newSecret, unwire, wire } from "./ids";
import { Hub } from "./realtime";
import { roomView } from "./room-view";

export type AppOptions = { db: Db; config: Config; rateLimit?: boolean };

type User = { uuid: string; id: string; displayName: string };

export async function buildApp({ db, config, rateLimit: limited = true }: AppOptions) {
  const app = Fastify({
    logger: { level: config.logLevel },
    // A hop count; proxy-addr accepts a number although Fastify's typings omit it.
    trustProxy: (config.trustProxy > 0 ? config.trustProxy : false) as boolean,
    bodyLimit: LIMITS.maxFrameBytes,
  });
  const hub = new Hub(db, config, app.log);

  await app.register(helmet);
  await app.register(cors, {
    origin: config.corsOrigins,
    methods: ["GET", "POST"],
    allowedHeaders: ["authorization", "content-type"],
  });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_req, ctx) => ({ statusCode: 429, ttl: ctx.ttl, message: "rate limited" }),
  });
  await app.register(websocket, { options: { maxPayload: LIMITS.maxFrameBytes } });
  app.addHook("onClose", () => hub.shutdown());

  app.setErrorHandler((err, _req, reply) => {
    const e = err as { statusCode?: number; ttl?: number };
    let error: AppError;
    if (err instanceof AppError) error = err;
    else if (err instanceof ZodError) {
      error = new AppError("invalid_body", "Invalid request.", {
        issues: err.issues.map((i) => ({ path: i.path, message: i.message })),
      });
    } else if (e.statusCode === 429) {
      error = new AppError("rate_limited", "Slow down.", { retryAfterMs: e.ttl ?? 0 }, true);
    } else if (e.statusCode && e.statusCode < 500) {
      error = new AppError("invalid_body", "Invalid request.");
    } else {
      app.log.error({ err }, "request failed");
      error = new AppError("internal", "Internal error.");
    }
    reply.code(ERROR_HTTP_STATUS[error.code as keyof typeof ERROR_HTTP_STATUS] ?? 409).send({ error: error.body() });
  });
  app.setNotFoundHandler((_req, reply) =>
    reply.code(404).send({ error: roomNotFound().body() }),
  );

  const limit = (max: number, timeWindow: string, byToken = false) =>
    limited
      ? {
          config: {
            rateLimit: {
              max,
              timeWindow,
              ...(byToken && { keyGenerator: (r: FastifyRequest) => r.headers.authorization ?? r.ip }),
            },
          },
        }
      : {};

  async function authUser(req: FastifyRequest): Promise<User> {
    const m = /^Bearer (acd_[0-9a-f]{56})$/.exec(req.headers.authorization ?? "");
    if (!m) throw unauthenticated();
    const row = (
      await db.query(
        `with t as (
           update device_tokens set last_used_at = now()
           where token_hash = $1 and revoked_at is null returning user_id)
         select u.id, u.display_name from users u join t on t.user_id = u.id`,
        [hashSecret(m[1]!)],
      )
    ).rows[0];
    if (!row) throw unauthenticated();
    return { uuid: row.id, id: wire("usr", row.id), displayName: row.display_name };
  }

  /** The room's uuid, after checking it exists, is live, and `user` is a member. */
  async function memberRoom(q: Queryable, rawId: string, user: User): Promise<string> {
    const uuid = unwire("rm", rawId);
    if (!uuid) throw roomNotFound();
    const r = (
      await q.query(
        `select status, expires_at < now() as expired,
                exists(select 1 from room_members where room_id = r.id and user_id = $2) as member
         from rooms r where r.id = $1`,
        [uuid, user.uuid],
      )
    ).rows[0];
    if (!r) throw roomNotFound();
    if (!r.member) throw forbidden("You are not a member of this room.");
    if (r.status === "ended" || r.expired) throw roomEnded();
    return uuid;
  }

  async function roomDetail(uuid: string) {
    const [room, state] = await Promise.all([roomView(db, uuid), hub.state(uuid)]);
    if (!room || !state) throw roomNotFound();
    return { room, media: state.media, timeline: state.timeline };
  }

  await app.register(
    async (v1) => {
      v1.get("/ws", { websocket: true, ...limit(20, "10 minutes") }, (socket) => hub.connect(socket));

      v1.post("/auth/guest", limit(5, "1 hour"), async (req) => {
        const { displayName } = GuestRequest.parse(req.body);
        const token = newSecret("acd");
        const user = await db.tx(async (q) => {
          const u = (
            await q.query("insert into users (display_name) values ($1) returning id, created_at", [displayName])
          ).rows[0];
          await q.query("insert into device_tokens (user_id, token_hash) values ($1, $2)", [
            u.id,
            hashSecret(token),
          ]);
          return u;
        });
        return { userId: wire("usr", user.id), displayName, deviceToken: token, createdAt: iso(user.created_at) };
      });

      v1.post("/me/name", limit(10, "1 hour", true), async (req) => {
        const user = await authUser(req);
        const { displayName } = RenameRequest.parse(req.body);
        await db.query("update users set display_name = $1 where id = $2", [displayName, user.uuid]);
        await hub.renamed(user.uuid, displayName);
        return { userId: user.id, displayName };
      });

      v1.post("/auth/ws-ticket", async (req) => {
        const user = await authUser(req);
        const ticket = newSecret("wst");
        const row = (
          await db.query(
            `insert into ws_tickets (user_id, ticket_hash, expires_at)
             values ($1, $2, now() + interval '60 seconds') returning expires_at`,
            [user.uuid, hashSecret(ticket)],
          )
        ).rows[0];
        return { ticket, expiresAt: iso(row.expires_at) };
      });

      v1.post("/rooms", limit(10, "1 hour", true), async (req) => {
        const user = await authUser(req);
        const body = CreateRoomRequest.parse(req.body);
        const invite = newSecret("inv");
        const mediaId = body.media ? newMediaId() : null;
        const uuid = await db.tx(async (q) => {
          const room = (
            await q.query(
              `insert into rooms (host_id, name, invite_token_hash, keep_in_sync, expires_at)
               values ($1, $2, $3, $4, now() + $5::float8 * interval '1 hour') returning id`,
              [user.uuid, body.name, hashSecret(invite), body.keepInSync, config.roomTtlHours],
            )
          ).rows[0].id as string;
          await q.query("insert into room_members (room_id, user_id, role) values ($1, $2, 'host')", [
            room,
            user.uuid,
          ]);
          await q.query(
            `insert into room_timeline_snapshots (room_id, media_id, anchor_server_time, media_descriptor)
             values ($1, $2, $3, $4::jsonb)`,
            [room, mediaId, Date.now(), body.media ? JSON.stringify(body.media) : null],
          );
          return room;
        });
        const room = await roomView(db, uuid);
        return {
          room,
          inviteToken: invite,
          inviteUrl: `absolute-cinema://join?room=${wire("rm", uuid)}&token=${invite}`,
        };
      });

      v1.post<{ Params: { id: string } }>("/rooms/:id/join", limit(10, "10 minutes"), async (req) => {
        const user = await authUser(req);
        const { inviteToken } = JoinRoomRequest.parse(req.body);
        const uuid = unwire("rm", req.params.id);
        if (!uuid) throw roomNotFound();
        const joined = await db
          .tx(async (q) => {
            const r = (
              await q.query(
                `select status, expires_at < now() as expired, invite_token_hash from rooms
                 where id = $1 for update`,
                [uuid],
              )
            ).rows[0];
            if (!r) throw roomNotFound();
            if (r.status === "ended" || r.expired) throw roomEnded();
            const members = (
              await q.query("select user_id from room_members where room_id = $1", [uuid])
            ).rows;
            if (members.some((m) => m.user_id === user.uuid)) return false;
            const expected = Buffer.from(r.invite_token_hash);
            const given = hashSecret(inviteToken);
            if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
              throw new AppError("invalid_invite", "This invitation is invalid or expired.");
            }
            if (members.length >= LIMITS.maxRoomMembers) {
              throw new AppError("room_full", "This room already has two members.");
            }
            await q.query("insert into room_members (room_id, user_id) values ($1, $2)", [uuid, user.uuid]);
            await q.query("update rooms set status = 'active', updated_at = now() where id = $1", [uuid]);
            return true;
          })
          .catch((error) => {
            // Backstop trigger fired: a concurrent join slipped past the row lock.
            throw error instanceof Error && error.message.includes("room_full")
              ? new AppError("room_full", "This room already has two members.")
              : error;
          });
        if (joined) await hub.memberJoined(uuid, user.uuid, user.displayName);
        return roomDetail(uuid);
      });

      v1.get<{ Params: { id: string } }>("/rooms/:id", async (req) => {
        const user = await authUser(req);
        return roomDetail(await memberRoom(db, req.params.id, user));
      });

      v1.post<{ Params: { id: string } }>("/rooms/:id/close", async (req, reply) => {
        const user = await authUser(req);
        const uuid = await memberRoom(db, req.params.id, user);
        const host = (await db.query("select host_id from rooms where id = $1", [uuid])).rows[0];
        if (host?.host_id !== user.uuid) throw forbidden("Only the host can close the room.");
        await db.query("update rooms set status = 'ended', ended_at = now(), updated_at = now() where id = $1", [uuid]);
        await hub.roomClosed(uuid, "closed by host");
        return reply.code(204).send();
      });

      v1.post<{ Params: { id: string } }>("/rooms/:id/leave", async (req, reply) => {
        const user = await authUser(req);
        const uuid = await memberRoom(db, req.params.id, user);
        const empty = await db.tx(async (q) => {
          await q.query("delete from room_members where room_id = $1 and user_id = $2", [uuid, user.uuid]);
          const left = (await q.query("select 1 from room_members where room_id = $1", [uuid])).rows.length;
          if (left === 0) {
            await q.query("update rooms set status = 'ended', ended_at = now(), updated_at = now() where id = $1", [uuid]);
          }
          return left === 0;
        });
        await hub.memberLeft(uuid, user.uuid, "left");
        if (empty) await hub.roomClosed(uuid, "room empty");
        return reply.code(204).send();
      });

      v1.get<{ Params: { id: string } }>("/rooms/:id/messages", async (req) => {
        const user = await authUser(req);
        const uuid = await memberRoom(db, req.params.id, user);
        const query = MessagesQuery.parse(req.query);
        const before = query.before ? unwire("msg", query.before) : null;
        if (query.before && !before) throw new AppError("invalid_body", "Invalid cursor.");
        const rows = (
          await db.query(
            `select m.id, m.sender_id, u.display_name, m.content, m.created_at
             from chat_messages m join users u on u.id = m.sender_id
             where m.room_id = $1 and ($2::uuid is null or (m.created_at, m.id) <
               (select created_at, id from chat_messages where id = $2 and room_id = $1))
             order by m.created_at desc, m.id desc limit $3`,
            [uuid, before, query.limit + 1],
          )
        ).rows;
        const page = rows.slice(0, query.limit);
        return {
          messages: page.map((m) => ({
            id: wire("msg", m.id),
            senderId: wire("usr", m.sender_id),
            displayName: m.display_name,
            content: m.content,
            createdAt: iso(m.created_at),
          })),
          nextBefore: rows.length > query.limit ? wire("msg", page.at(-1)!.id) : null,
        };
      });

      v1.get("/voice/ice", async (req) => {
        const user = await authUser(req);
        if (!config.voice.enabled) throw forbidden("Voice is disabled.");
        const { realm, secret } = config.voice;
        const expires = Math.floor(Date.now() / 1000) + 3600;
        const username = `${expires}:${user.id}`;
        return {
          stunUrls: [`stun:${realm}:3478`],
          turn: {
            urls: [`turn:${realm}:3478?transport=udp`, `turn:${realm}:3478?transport=tcp`],
            username,
            credential: createHmac("sha1", secret).update(username).digest("base64"),
            expiresAt: iso(new Date(expires * 1000)),
          },
        };
      });

      v1.get("/health", async (_req, reply) => {
        const dbOk = await db.query("select 1").then(
          () => true,
          () => false,
        );
        return reply.code(dbOk ? 200 : 503).send({
          status: dbOk ? "ok" : "error",
          version: config.version,
          time: new Date().toISOString(),
          db: dbOk ? "ok" : "error",
        });
      });

      v1.get("/config", async () =>
        ConfigResponse.parse({
          protocolVersion: PROTOCOL_VERSION,
          maxRoomMembers: LIMITS.maxRoomMembers,
          features: { voice: config.voice.enabled, youtube: false, websiteAdapters: false },
          turnRealm: config.voice.realm,
        }),
      );
    },
    { prefix: "/v1" },
  );

  return app;
}
