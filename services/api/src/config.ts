import { z } from "zod";

const Env = z.object({
  NODE_ENV: z.string().default("development"),
  LOG_LEVEL: z.string().default("info"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default("127.0.0.1"),
  DATABASE_URL: z.string().min(1),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /** Comma-separated origins of the desktop WebView (Tauri). */
  CORS_ORIGINS: z.string().default("tauri://localhost,http://tauri.localhost,http://localhost:1420"),
  ROOM_TTL_HOURS: z.coerce.number().positive().default(24),
  VOICE_ENABLED: z.stringbool().default(false),
  TURN_REALM: z.string().default(""),
  TURN_SECRET: z.string().default(""),
});

export type Config = {
  logLevel: string;
  port: number;
  host: string;
  databaseUrl: string;
  trustProxy: number;
  corsOrigins: string[];
  roomTtlHours: number;
  voice: { enabled: boolean; realm: string; secret: string };
  version: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = Env.parse(env);
  if (e.VOICE_ENABLED && (!e.TURN_REALM || !e.TURN_SECRET)) {
    throw new Error("VOICE_ENABLED requires TURN_REALM and TURN_SECRET");
  }
  return {
    logLevel: e.LOG_LEVEL,
    port: e.PORT,
    host: e.HOST,
    databaseUrl: e.DATABASE_URL,
    trustProxy: e.TRUST_PROXY,
    corsOrigins: e.CORS_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean),
    roomTtlHours: e.ROOM_TTL_HOURS,
    voice: { enabled: e.VOICE_ENABLED, realm: e.TURN_REALM, secret: e.TURN_SECRET },
    version: "0.1.0",
  };
}
