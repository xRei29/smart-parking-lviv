import { sql } from "kysely";
import { afterAll, describe, expect, it } from "vitest";
import { DataProtector } from "../security/crypto.js";
import { createDb } from "./client.js";
import { seedDemoHistory } from "./seedDemoHistory.js";

// Load the root .env when running locally; CI passes DATABASE_URL directly.
try {
  process.loadEnvFile(new URL("../../../../.env", import.meta.url));
} catch {
  // no .env file: rely on the real environment
}

class Rollback extends Error {}

describe("demo history", { timeout: 60_000 }, () => {
  const db = createDb(process.env["DATABASE_URL"] ?? "");
  const protector = new DataProtector("ab".repeat(32), "s".repeat(32));
  afterAll(async () => {
    await db.destroy();
  });

  it("fills the last 30 days, can be run again without duplicates, and touches nothing else", async () => {
    try {
      await db.transaction().execute(async (trx) => {
        // the demo accounts may be missing in a clean test database: make them for this test
        for (const login of ["driver", "inspector"]) {
          await sql`INSERT INTO users (login, role, name_enc) VALUES (${login}, ${login}, 'x')
                    ON CONFLICT (login) DO NOTHING`.execute(trx);
        }
        const now = new Date("2026-11-15T12:00:00Z");
        // sessions that are open after `now` already (real use of the app): not the seed's business
        const openAfterNow = async () =>
          (
            await sql<{ id: number }>`
              SELECT id FROM parking_sessions
              WHERE status = 'ACTIVE' AND started_at > ${now} ORDER BY id`.execute(trx)
          ).rows.map((r) => r.id);
        const openBefore = await openAfterNow();
        const first = await seedDemoHistory(trx, protector, now);
        expect(first.sessions).toBeGreaterThan(100);
        expect(first.fines).toBe(28);

        // Only the demo rows are counted: other test files work in the same database at the same
        // time, and the number of ALL payments or fines changes under our feet.
        const where: Record<string, string> = {
          payments: "idempotency_key LIKE 'demo-%'",
          fines: "note LIKE '[demo]%'",
        };
        const count = async (table: string) =>
          Number(
            (
              await sql
                .raw<{ n: string }>(`SELECT count(*) AS n FROM ${table} WHERE ${where[table]}`)
                .execute(trx)
            ).rows[0]!.n,
          );
        const before = { payments: await count("payments"), fines: await count("fines") };

        // payments are spread over many days and are all successful, by order or by fine
        const days = await sql<{ n: string }>`
          SELECT count(DISTINCT (updated_at AT TIME ZONE 'Europe/Kyiv')::date) AS n
          FROM payments WHERE idempotency_key LIKE 'demo-%'`.execute(trx);
        expect(Number(days.rows[0]!.n)).toBeGreaterThanOrEqual(25);
        const kinds = await sql<{ target_type: string }>`
          SELECT DISTINCT target_type FROM payments WHERE idempotency_key LIKE 'demo-%'
          ORDER BY 1`.execute(trx);
        expect(kinds.rows.map((r) => r.target_type)).toEqual(["fine", "order"]);

        // nothing is in the future, and the seed leaves no session of its own open
        expect(await openAfterNow()).toEqual(openBefore);

        // a second run replaces the first one
        const second = await seedDemoHistory(trx, protector, now);
        expect(second).toEqual(first);
        expect(await count("payments")).toBe(before.payments);
        expect(await count("fines")).toBe(before.fines);
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  });
});
