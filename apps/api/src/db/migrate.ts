import type { Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import { createDb, type Database } from "./client.js";
import { migrations } from "./migrations/index.js";
import { loadEnv } from "../env.js";

export type Direction = "up" | "down";

/** Applies all pending migrations ("up") or reverts the last one ("down"). */
export async function runMigrations(db: Kysely<Database>, direction: Direction = "up") {
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  const { error, results } =
    direction === "up" ? await migrator.migrateToLatest() : await migrator.migrateDown();

  for (const result of results ?? []) {
    console.log(`${result.status}: ${result.migrationName} (${result.direction})`);
  }
  if (error) throw error;
  if (!results?.length) console.log("Nothing to migrate.");
}

// CLI entry: `pnpm db:migrate` or `pnpm db:migrate down`
const direction: Direction = process.argv[2] === "down" ? "down" : "up";
const db = createDb(loadEnv().DATABASE_URL);
try {
  await runMigrations(db, direction);
} catch (error) {
  console.error("Migration failed:", error);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
