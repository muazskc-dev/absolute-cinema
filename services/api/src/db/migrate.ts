import { loadConfig } from "../config";
import { createPgDb, migrate } from "./index";

const db = createPgDb(loadConfig().databaseUrl);
try {
  const applied = await migrate(db);
  console.log(applied.length ? `applied: ${applied.join(", ")}` : "up to date");
} finally {
  await db.close();
}
