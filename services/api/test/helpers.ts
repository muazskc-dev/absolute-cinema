import { PGlite } from "@electric-sql/pglite";
import { ServerMessage } from "@absolute-cinema/protocol";
import type { FastifyInstance } from "fastify";

import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { createPgDb, migrate, type Db, type Queryable } from "../src/db";

type Runner = Pick<PGlite, "query" | "exec">;

// exec handles the multi-statement migrations; query handles parameters.
const wrap = (r: Runner): Queryable => ({
  query: async (sql, params) =>
    ((params?.length ? await r.query(sql, params) : (await r.exec(sql)).at(-1)) ?? {
      rows: [],
    }) as { rows: any[] },
});

export function pgliteDb(pg: PGlite): Db {
  return {
    ...wrap(pg),
    tx: (fn) => pg.transaction((tx) => fn(wrap(tx))),
    close: () => pg.close(),
  };
}

/**
 * PGlite by default; set TEST_DATABASE_URL to run against a real PostgreSQL.
 * Each server gets its own schema there, dropped on close.
 */
async function testDb(): Promise<{ db: Db; dispose: () => Promise<void> }> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const db = pgliteDb(new PGlite());
    return { db, dispose: () => db.close().catch(() => undefined) };
  }
  const schema = `t_${Math.random().toString(36).slice(2, 10)}`;
  const admin = createPgDb(url);
  await admin.query(`create schema ${schema}`);
  const sep = url.includes("?") ? "&" : "?";
  const db = createPgDb(`${url}${sep}options=-c%20search_path%3D${schema}`);
  return {
    db,
    dispose: async () => {
      await db.close();
      await admin.query(`drop schema ${schema} cascade`);
      await admin.close();
    },
  };
}

export type TestServer = {
  app: FastifyInstance;
  db: Db;
  base: string;
  close(): Promise<void>;
};

export async function startServer(
  env: Record<string, string> = {},
  opts: { rateLimit?: boolean } = {},
): Promise<TestServer> {
  const { db, dispose } = await testDb();
  await migrate(db);
  const config = loadConfig({ DATABASE_URL: "unused", LOG_LEVEL: "silent", ...env });
  const app = await buildApp({ db, config, rateLimit: opts.rateLimit ?? false });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as { port: number };
  return {
    app,
    db,
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      await app.close();
      await dispose();
    },
  };
}

export async function api(
  srv: TestServer,
  method: "GET" | "POST",
  path: string,
  opts: { token?: string; body?: unknown } = {},
) {
  const res = await fetch(`${srv.base}/v1${path}`, {
    method,
    headers: {
      ...(opts.token && { authorization: `Bearer ${opts.token}` }),
      ...(opts.body !== undefined && { "content-type": "application/json" }),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

export type Guest = { userId: string; displayName: string; deviceToken: string };

export async function guest(srv: TestServer, displayName: string): Promise<Guest> {
  return (await api(srv, "POST", "/auth/guest", { body: { displayName } })).body;
}

/** A WebSocket client that checks every server frame against the protocol schema. */
export class Client {
  frames: any[] = [];
  invalid: unknown[] = [];
  closed: Promise<number>;
  private waiters: (() => void)[] = [];

  private constructor(readonly ws: WebSocket) {
    this.ws.addEventListener("message", (e) => {
      const frame = JSON.parse(String(e.data));
      const parsed = ServerMessage.safeParse(frame);
      if (!parsed.success) this.invalid.push({ frame, issues: parsed.error.issues });
      this.frames.push(frame);
      this.waiters.splice(0).forEach((w) => w());
    });
    this.closed = new Promise((resolve) => this.ws.addEventListener("close", (e) => resolve(e.code)));
  }

  static async open(srv: TestServer): Promise<Client> {
    const ws = new WebSocket(`${srv.base.replace("http", "ws")}/v1/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve());
      ws.addEventListener("error", () => reject(new Error("ws failed to open")));
    });
    return new Client(ws);
  }

  /** Open, authenticate with a fresh ticket, and wait for auth.ok. */
  static async login(srv: TestServer, g: Guest): Promise<Client> {
    const { ticket } = (await api(srv, "POST", "/auth/ws-ticket", { token: g.deviceToken })).body;
    const c = await Client.open(srv);
    c.send("authenticate", { ticket });
    await c.next("auth.ok");
    return c;
  }

  send(event: string, data: unknown, requestId?: string) {
    this.ws.send(JSON.stringify({ v: 1, event, ...(requestId && { requestId }), data }));
  }

  sendRaw(text: string) {
    this.ws.send(text);
  }

  /** Consume the next frame with this event (optionally matching a predicate). */
  async next(event: string, match: (data: any) => boolean = () => true, ms = 3000): Promise<any> {
    const deadline = Date.now() + ms;
    for (;;) {
      const i = this.frames.findIndex((f) => f.event === event && match(f.data));
      if (i >= 0) return this.frames.splice(i, 1)[0];
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`timed out waiting for ${event}; have ${this.frames.map((f) => f.event)}`);
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, left);
        this.waiters.push(() => (clearTimeout(t), resolve()));
      });
    }
  }

  /** Assert no frame with this event arrives within `ms`. */
  async none(event: string, ms = 150): Promise<void> {
    await new Promise((r) => setTimeout(r, ms));
    if (this.frames.some((f) => f.event === event)) throw new Error(`unexpected ${event}`);
  }

  close() {
    this.ws.close();
  }
}

export const localMedia = {
  kind: "local",
  name: "movie.mkv",
  sizeBytes: 1_000_000,
  durationSec: 600,
  fingerprint: "abc123",
};
