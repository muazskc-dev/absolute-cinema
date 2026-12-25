import { RestErrorResponse } from "@absolute-cinema/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { cleanup } from "../src/db";
import { unwire } from "../src/ids";
import { applyIntent } from "../src/timeline";
import { Client, api, guest, localMedia, startServer, type Guest, type TestServer } from "./helpers";

let srv: TestServer;
beforeAll(async () => {
  srv = await startServer();
}, 30_000);
afterAll(() => srv.close());

/** Host creates a room, guest joins by invite. */
async function pair() {
  const host = await guest(srv, "Ada");
  const peer = await guest(srv, "Bo");
  const created = (await api(srv, "POST", "/rooms", { token: host.deviceToken, body: { name: "Friday" } })).body;
  const joined = await api(srv, "POST", `/rooms/${created.room.id}/join`, {
    token: peer.deviceToken,
    body: { inviteToken: created.inviteToken },
  });
  expect(joined.status).toBe(200);
  return { host, peer, roomId: created.room.id as string, invite: created.inviteToken as string };
}

/** Both sockets subscribed, media proposed and both ready. Returns clients and the media id. */
async function readyRoom() {
  const { host, peer, roomId } = await pair();
  const a = await Client.login(srv, host);
  const b = await Client.login(srv, peer);
  a.send("room.subscribe", { roomId });
  b.send("room.subscribe", { roomId });
  await a.next("room.snapshot");
  await b.next("room.snapshot");
  a.send("media.propose", localMedia);
  const { data: media } = await a.next("media.proposed");
  await b.next("media.proposed");
  for (const c of [a, b]) c.send("media.ready", { mediaId: media.mediaId, ready: true });
  await a.next("media.state", (d) => d.readyBy.length === 2);
  const initial = await a.next("playback.state");
  await b.next("playback.state");
  return { a, b, host, peer, roomId, mediaId: media.mediaId as string, revision: initial.data.revision as number };
}

describe("REST", () => {
  it("serves health and config", async () => {
    expect((await api(srv, "GET", "/health")).body).toMatchObject({ status: "ok", db: "ok" });
    expect((await api(srv, "GET", "/config")).body).toMatchObject({
      protocolVersion: 1,
      maxRoomMembers: 2,
      features: { voice: false },
    });
  });

  it("creates a room, joins by invite and enforces two members", async () => {
    const { host, peer, roomId, invite } = await pair();
    const third = await guest(srv, "Cy");

    const full = await api(srv, "POST", `/rooms/${roomId}/join`, { token: third.deviceToken, body: { inviteToken: invite } });
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe("room_full");

    const detail = await api(srv, "GET", `/rooms/${roomId}`, { token: host.deviceToken });
    expect(detail.body.room.members.map((m: any) => m.role)).toEqual(["host", "guest"]);
    expect(detail.body.room.status).toBe("active");
    expect(detail.body.timeline).toMatchObject({ mediaId: null, paused: true, revision: 0 });

    expect((await api(srv, "GET", `/rooms/${roomId}`, { token: third.deviceToken })).status).toBe(403);
    expect((await api(srv, "GET", `/rooms/${roomId}`, { token: peer.deviceToken })).status).toBe(200);
    // Joining again as a member is idempotent.
    expect((await api(srv, "POST", `/rooms/${roomId}/join`, { token: peer.deviceToken, body: { inviteToken: invite } })).status).toBe(200);
  });

  it("rejects a wrong invite, unknown rooms and missing credentials", async () => {
    const host = await guest(srv, "Ada");
    const other = await guest(srv, "Bo");
    const { room } = (await api(srv, "POST", "/rooms", { token: host.deviceToken, body: { name: "R" } })).body;
    const bad = await api(srv, "POST", `/rooms/${room.id}/join`, {
      token: other.deviceToken,
      body: { inviteToken: `inv_${"0".repeat(56)}` },
    });
    expect([bad.status, bad.body.error.code]).toEqual([409, "invalid_invite"]);
    expect((await api(srv, "GET", "/rooms/rm_0123", { token: host.deviceToken })).status).toBe(404);
    expect((await api(srv, "GET", `/rooms/${room.id}`)).status).toBe(401);
    expect((await api(srv, "GET", `/rooms/${room.id}`, { token: "acd_nope" })).status).toBe(401);
    const invalid = await api(srv, "POST", "/auth/guest", { body: { displayName: "" } });
    expect([invalid.status, invalid.body.error.code]).toEqual([400, "invalid_body"]);
    expect(RestErrorResponse.safeParse(invalid.body).success).toBe(true);
  });

  it("validates and authenticates a name change", async () => {
    const ada = await guest(srv, "Ada");
    for (const displayName of ["", "   ", "x".repeat(41)]) {
      const bad = await api(srv, "POST", "/me/name", { token: ada.deviceToken, body: { displayName } });
      expect(bad.status, JSON.stringify(displayName)).toBe(400);
      expect(bad.body.error.code).toBe("invalid_body");
    }
    expect((await api(srv, "POST", "/me/name", { token: ada.deviceToken, body: { displayName: "A", extra: 1 } })).status).toBe(400);
    expect((await api(srv, "POST", "/me/name", { body: { displayName: "Ada" } })).status).toBe(401);
    // A failed attempt changes nothing.
    const row = await srv.db.query("select display_name from users where id = $1", [unwire("usr", ada.userId)]);
    expect(row.rows[0].display_name).toBe("Ada");
  });

  it("closes a room (host only) and reports it as ended", async () => {
    const { host, peer, roomId } = await pair();
    expect((await api(srv, "POST", `/rooms/${roomId}/close`, { token: peer.deviceToken })).status).toBe(403);
    expect((await api(srv, "POST", `/rooms/${roomId}/close`, { token: host.deviceToken })).status).toBe(204);
    const after = await api(srv, "GET", `/rooms/${roomId}`, { token: host.deviceToken });
    expect([after.status, after.body.error.code]).toEqual([410, "room_ended"]);
  });

  it("ends the room when both members leave", async () => {
    const { host, peer, roomId } = await pair();
    expect((await api(srv, "POST", `/rooms/${roomId}/leave`, { token: peer.deviceToken })).status).toBe(204);
    expect((await api(srv, "GET", `/rooms/${roomId}`, { token: host.deviceToken })).body.room.members).toHaveLength(1);
    await api(srv, "POST", `/rooms/${roomId}/leave`, { token: host.deviceToken });
    const rows = (await srv.db.query("select status from rooms order by created_at desc limit 1")).rows;
    expect(rows[0].status).toBe("ended");
  });

  it("denies voice credentials while voice is disabled", async () => {
    const g = await guest(srv, "Ada");
    expect((await api(srv, "GET", "/voice/ice", { token: g.deviceToken })).status).toBe(403);
  });

  it("deletes rooms a day past expiry", async () => {
    const { roomId } = await pair();
    await srv.db.query("update rooms set expires_at = now() - interval '25 hours'");
    await cleanup(srv.db);
    expect((await srv.db.query("select 1 from rooms")).rows).toHaveLength(0);
    expect(roomId).toBeTruthy();
  });
});

describe("WebSocket", () => {
  it("authenticates with a single-use ticket and rejects reuse", async () => {
    const g = await guest(srv, "Ada");
    const { ticket } = (await api(srv, "POST", "/auth/ws-ticket", { token: g.deviceToken })).body;
    const first = await Client.open(srv);
    first.send("authenticate", { ticket });
    expect((await first.next("auth.ok")).data.user.userId).toBe(g.userId);

    const reuse = await Client.open(srv);
    reuse.send("authenticate", { ticket });
    expect((await reuse.next("error")).data.code).toBe("unauthenticated");
    expect(await reuse.closed).toBe(4401);
    first.close();
  });

  it("closes sockets that talk before authenticating or send junk", async () => {
    const early = await Client.open(srv);
    early.send("chat.typing", { typing: true });
    expect(await early.closed).toBe(4401);

    const g = await guest(srv, "Ada");
    const junk = await Client.login(srv, g);
    for (let i = 0; i < 3; i++) junk.sendRaw("{nope");
    expect(await junk.closed).toBe(1008);
  });

  it("refuses non-members and returns a schema-valid snapshot to members", async () => {
    const { host, roomId } = await pair();
    const outsider = await Client.login(srv, await guest(srv, "Cy"));
    outsider.send("room.subscribe", { roomId });
    expect((await outsider.next("error")).data.code).toBe("forbidden");

    const a = await Client.login(srv, host);
    a.send("room.subscribe", { roomId }, "c_1");
    const snap = await a.next("room.snapshot");
    expect(snap.requestId).toBeUndefined(); // snapshot is not an ack of the request id
    expect(snap.data.members).toHaveLength(2);
    expect(snap.data.timeline.revision).toBe(0);
    expect(a.invalid).toEqual([]);
    a.close();
    outsider.close();
  });

  it("gates playback on both members being ready, then syncs intents", async () => {
    const { host, peer, roomId } = await pair();
    const a = await Client.login(srv, host);
    const b = await Client.login(srv, peer);
    for (const c of [a, b]) c.send("room.subscribe", { roomId });
    await a.next("room.snapshot");
    await b.next("room.snapshot");

    a.send("media.propose", localMedia);
    const { data: media } = await a.next("media.proposed");
    const initial = await a.next("playback.state");
    expect(initial.data).toMatchObject({ reason: "initial", paused: true, anchorPosition: 0, mediaId: media.mediaId });

    a.send("playback.intent", { action: "play", baseRevision: initial.data.revision });
    expect((await a.next("error")).data).toMatchObject({ code: "forbidden", details: { reason: "not_ready" } });

    for (const c of [a, b]) c.send("media.ready", { mediaId: media.mediaId, ready: true });
    await b.next("media.state", (d) => d.readyBy.length === 2);

    a.send("playback.intent", { action: "play", baseRevision: initial.data.revision }, "c_play");
    const played = await b.next("playback.state", (d) => d.reason === "intent");
    expect(played.data).toMatchObject({ paused: false, revision: initial.data.revision + 1, controllerId: host.userId });
    expect(a.invalid).toEqual([]);
    expect(b.invalid).toEqual([]);
    a.close();
    b.close();
  });

  it("rejects stale revisions with the current state and dedupes request ids", async () => {
    const { a, b, revision } = await readyRoom();
    a.send("playback.intent", { action: "seek", position: 30, baseRevision: revision }, "c_seek");
    await a.next("playback.state", (d) => d.reason === "intent");
    await b.next("playback.state", (d) => d.reason === "intent");

    b.send("playback.intent", { action: "pause", baseRevision: revision });
    expect((await b.next("error")).data).toMatchObject({ code: "stale_revision", details: { currentRevision: revision + 1 } });
    expect((await b.next("playback.state")).data).toMatchObject({ reason: "recovery", revision: revision + 1 });

    a.send("playback.intent", { action: "seek", position: 30, baseRevision: revision }, "c_seek");
    expect((await a.next("playback.state")).data.revision).toBe(revision + 1); // replayed, not re-applied
    await b.none("playback.state");

    a.send("playback.intent", { action: "seek", position: 9999, baseRevision: revision + 1 });
    expect((await a.next("playback.state", (d) => d.revision === revision + 2)).data.anchorPosition).toBe(600); // clamped to duration
    a.close();
    b.close();
  });

  it("pauses both sides while a member buffers, then schedules a resume", async () => {
    const { a, b, revision } = await readyRoom();
    a.send("playback.intent", { action: "play", position: 100, baseRevision: revision });
    const playing = await b.next("playback.state", (d) => d.reason === "intent");
    await a.next("playback.state", (d) => d.reason === "intent");

    b.send("playback.report", { position: 99.5, paused: false, buffering: true, rate: 1 });
    const paused = await a.next("playback.state", (d) => d.reason === "buffering");
    expect(paused.data).toMatchObject({ paused: true, revision: playing.data.revision + 1 });
    expect(paused.data.anchorPosition).toBeLessThanOrEqual(99.5);

    a.send("playback.report", { position: 99.5, paused: true, buffering: false, rate: 1 });
    await a.none("playback.state"); // only the buffering member can resume it

    b.send("playback.report", { position: 99.5, paused: true, buffering: false, rate: 1 });
    const resumed = await a.next("playback.state", (d) => d.reason === "resume");
    expect(resumed.data.paused).toBe(false);
    expect(resumed.data.anchorServerTime).toBeGreaterThan(Date.now());
    expect((await b.next("playback.report.ack")).data).toHaveProperty("driftMs");
    a.close();
    b.close();
  });

  it("persists chat, echoes with the client id and pages history", async () => {
    const { a, b, roomId, host } = await readyRoom();
    a.send("chat.send", { clientId: "local_1", content: "  hello\u0000 " }, "c_chat");
    const echo = await a.next("chat.message");
    expect(echo.data).toMatchObject({ content: "hello", clientId: "local_1", senderId: host.userId, displayName: "Ada" });
    expect(echo.requestId).toBe("c_chat");
    expect((await b.next("chat.message")).data.id).toBe(echo.data.id);
    for (let i = 2; i <= 4; i++) a.send("chat.send", { clientId: `local_${i}`, content: `m${i}` });
    for (let i = 0; i < 3; i++) await b.next("chat.message");

    const page = await api(srv, "GET", `/rooms/${roomId}/messages?limit=2`, { token: host.deviceToken });
    expect(page.body.messages.map((m: any) => m.content)).toEqual(["m4", "m3"]);
    const older = await api(srv, "GET", `/rooms/${roomId}/messages?limit=5&before=${page.body.nextBefore}`, { token: host.deviceToken });
    expect(older.body.messages.map((m: any) => m.content)).toEqual(["m2", "hello"]);
    expect(older.body.nextBefore).toBeNull();

    b.send("chat.typing", { typing: true });
    expect((await a.next("chat.typing")).data.typing).toBe(true);
    await b.none("chat.typing");

    a.send("chat.reaction", { messageId: echo.data.id, emoji: "👍" });
    expect((await b.next("chat.reaction")).data).toMatchObject({ emoji: "👍", userId: host.userId });
    a.send("chat.reaction", { messageId: echo.data.id, emoji: "👍" });
    await b.next("chat.reaction");
    expect((await srv.db.query("select 1 from chat_reactions")).rows).toHaveLength(0); // toggled off
    a.send("chat.reaction", { messageId: "msg_" + "0".repeat(32), emoji: "👍" });
    expect((await a.next("error")).data.code).toBe("invalid_body");
    expect(a.invalid).toEqual([]);
    a.close();
    b.close();
  });

  it("renames a member for everyone already in the room", async () => {
    const { a, b, roomId, host, peer } = await readyRoom();

    const renamed = await api(srv, "POST", "/me/name", { token: host.deviceToken, body: { displayName: "  Ada L.  " } });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toEqual({ userId: host.userId, displayName: "Ada L." });

    // Both sockets hear it once; nobody is told that someone "joined".
    expect((await a.next("room.member.updated")).data).toEqual({ userId: host.userId, displayName: "Ada L." });
    expect((await b.next("room.member.updated")).data).toEqual({ userId: host.userId, displayName: "Ada L." });
    await b.none("room.member.joined");

    const detail = await api(srv, "GET", `/rooms/${roomId}`, { token: peer.deviceToken });
    expect(detail.body.room.members.map((m: any) => m.displayName)).toEqual(["Ada L.", "Bo"]);

    // New chat lines and history carry the new name.
    a.send("chat.send", { clientId: "local_1", content: "hi" });
    expect((await b.next("chat.message")).data.displayName).toBe("Ada L.");
    const history = await api(srv, "GET", `/rooms/${roomId}/messages?limit=5`, { token: peer.deviceToken });
    expect(history.body.messages[0].displayName).toBe("Ada L.");
    expect(a.invalid).toEqual([]);
    a.close();
    b.close();
  });

  it("answers pings and says voice is unavailable while disabled", async () => {
    const { a } = await readyRoom();
    a.send("connection.ping", { clientSent: 42 });
    expect((await a.next("connection.pong")).data.clientSent).toBe(42);
    a.send("voice.join", {});
    expect((await a.next("voice.unavailable")).data.reason).toBe("disabled");
    a.close();
  });

  it("tells the room when a member leaves or the host closes it", async () => {
    const { a, b, roomId, host, peer } = await readyRoom();
    await api(srv, "POST", `/rooms/${roomId}/leave`, { token: peer.deviceToken });
    expect((await a.next("room.member.left")).data).toMatchObject({ userId: peer.userId, reason: "left" });
    await b.next("room.member.left");

    await api(srv, "POST", `/rooms/${roomId}/close`, { token: host.deviceToken });
    expect((await a.next("room.closed")).data.reason).toBe("closed by host");
    expect(await a.closed).toBe(1000);
  });

  it("flushes the timeline to the database when the room empties", async () => {
    const { a, b, roomId, revision, host } = await readyRoom();
    a.send("playback.intent", { action: "seek", position: 12, baseRevision: revision });
    await b.next("playback.state", (d) => d.reason === "intent");
    a.close();
    b.close();
    const deadline = Date.now() + 3000;
    for (;;) {
      const detail = await api(srv, "GET", `/rooms/${roomId}`, { token: host.deviceToken });
      if (detail.body.timeline.revision === revision + 1) {
        expect(detail.body.timeline.anchorPosition).toBe(12);
        expect(detail.body.media.kind).toBe("local");
        return;
      }
      if (Date.now() > deadline) throw new Error("timeline was not persisted");
      await new Promise((r) => setTimeout(r, 50));
    }
  });
});

describe("applyIntent", () => {
  const tl = {
    mediaId: "md_1",
    anchorPosition: 10,
    anchorServerTime: 1000,
    playbackRate: 1,
    paused: false,
    revision: 3,
    controllerId: null,
  };

  it("derives the new anchor from where the timeline is now", () => {
    const paused = applyIntent(tl, { action: "pause", baseRevision: 3 }, "usr_a", 6000, null);
    expect(paused).toMatchObject({ paused: true, anchorPosition: 15, anchorServerTime: 6000, revision: 4, controllerId: "usr_a" });
    const faster = applyIntent(tl, { action: "set_rate", rate: 2, baseRevision: 3 }, "usr_a", 6000, null);
    expect(faster).toMatchObject({ playbackRate: 2, anchorPosition: 15, paused: false });
  });

  it("never rewinds while a scheduled start is still ahead", () => {
    const scheduled = { ...tl, anchorServerTime: 2000 };
    expect(applyIntent(scheduled, { action: "pause", baseRevision: 3 }, "usr_a", 1500, null).anchorPosition).toBe(10);
  });
});

describe("limits and voice", () => {
  it("rate limits guest creation per IP with the documented error", async () => {
    const limited = await startServer({}, { rateLimit: true });
    try {
      const statuses: number[] = [];
      let last: any;
      for (let i = 0; i < 6; i++) {
        last = await api(limited, "POST", "/auth/guest", { body: { displayName: "Ada" } });
        statuses.push(last.status);
      }
      expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
      expect(last.body.error).toMatchObject({ code: "rate_limited", retryable: true });
      expect(last.body.error.details.retryAfterMs).toBeGreaterThan(0);
    } finally {
      await limited.close();
    }
  }, 30_000);

  it("relays voice signals only between two voice participants", async () => {
    const voice = await startServer({ VOICE_ENABLED: "true", TURN_REALM: "turn.test", TURN_SECRET: "s3cret" });
    const prev = srv;
    srv = voice;
    try {
      const { a, b, host, peer } = await readyRoom();
      const offer = { to: peer.userId, type: "offer", payload: { sdp: "v=0", type: "offer" } };
      a.send("voice.signal", offer);
      expect((await a.next("voice.unavailable")).data).toBeDefined(); // not joined yet

      a.send("voice.join", {});
      expect((await a.next("voice.state")).data.participants).toEqual([host.userId]);
      b.send("voice.join", {});
      await a.next("voice.state", (d) => d.participants.length === 2);
      a.send("voice.signal", offer);
      expect((await b.next("voice.signal")).data).toMatchObject({ from: host.userId, type: "offer" });

      const ice = await api(voice, "GET", "/voice/ice", { token: host.deviceToken });
      expect(ice.body.turn.urls[0]).toBe("turn:turn.test:3478?transport=udp");
      expect(ice.body.turn.username.endsWith(`:${host.userId}`)).toBe(true);
      expect(a.invalid).toEqual([]);
      a.close();
      b.close();
    } finally {
      srv = prev;
      await voice.close();
    }
  }, 30_000);
});

export type { Guest };
