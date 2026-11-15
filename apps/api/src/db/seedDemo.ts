// CLI: `pnpm db:seed-demo` adds DEMO history for the last 30 days (sessions, payments, fines), so
// that the administrator's charts and the heat map of violations are not empty. It can be run
// again at any time: the previous demo history is replaced. Run `pnpm db:seed` first.
import { loadEnv } from "../env.js";
import { DataProtector } from "../security/crypto.js";
import { createDb } from "./client.js";
import { seedDemoHistory } from "./seedDemoHistory.js";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const summary = await db
    .transaction()
    .execute((trx) =>
      seedDemoHistory(trx, new DataProtector(env.ENCRYPTION_KEY, env.SERVER_SECRET)),
    );
  console.log(
    `demo history: ${summary.sessions} paid parking sessions, ${summary.fines} fines (${summary.finesPaid} paid)`,
  );
} catch (error) {
  console.error("Demo seeding failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
