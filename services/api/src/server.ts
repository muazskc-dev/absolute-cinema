import { buildApp } from "./app";
import { loadConfig } from "./config";
import { cleanup, createPgDb } from "./db";

const config = loadConfig();
const db = createPgDb(config.databaseUrl);
const app = await buildApp({ db, config });

const sweep = setInterval(
  () => cleanup(db).catch((err) => app.log.error({ err }, "cleanup failed")),
  60 * 60 * 1000,
);

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  clearInterval(sweep);
  await app.close();
  await db.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

await app.listen({ host: config.host, port: config.port });
