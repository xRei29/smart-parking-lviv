import { buildApp } from "./app.js";
import { createDb, pingDb } from "./db/client.js";
import { loadEnv } from "./env.js";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);

const app = await buildApp({
  corsOrigins: env.CORS_ORIGINS,
  checkDb: () => pingDb(db),
  logger: true,
});

async function shutdown(): Promise<void> {
  await app.close();
  await db.destroy();
}
process.on("SIGINT", () => void shutdown().then(() => process.exit(0)));
process.on("SIGTERM", () => void shutdown().then(() => process.exit(0)));

await app.listen({ port: env.API_PORT, host: "0.0.0.0" });
