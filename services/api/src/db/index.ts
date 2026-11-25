import pg from "pg";

import { MIGRATIONS } from "./migrations";

export interface Queryable {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/** The only database surface the app uses; `pg` in production, PGlite in tests. */
export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function createPgDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });
  return {
    query: (sql, params) => pool.query(sql, params as unknown[]) as Promise<{ rows: any[] }>,
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const result = await fn(client as unknown as Queryable);
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** Hourly job: drop rooms (and, by cascade, members/chat/snapshots) a day past expiry. */
export async function cleanup(db: Db): Promise<void> {
  await db.query("delete from rooms where expires_at < now() - interval '24 hours'");
  await db.query("delete from ws_tickets where expires_at < now() - interval '1 hour'");
}

export async function migrate(db: Db): Promise<string[]> {
  await db.query(
    "create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set(
    (await db.query<{ id: string }>("select id from schema_migrations")).rows.map((r) => r.id),
  );
  const applied: string[] = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    await db.tx(async (q) => {
      await q.query(m.sql);
      await q.query("insert into schema_migrations (id) values ($1)", [m.id]);
    });
    applied.push(m.id);
  }
  return applied;
}
