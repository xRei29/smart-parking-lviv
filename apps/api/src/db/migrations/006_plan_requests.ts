import { type Kysely, sql } from "kysely";

// Log of optimizer requests and answers: used for the experiments and for debugging.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE plan_requests (
      id          bigserial PRIMARY KEY,
      created_at  timestamptz NOT NULL DEFAULT now(),
      request     jsonb NOT NULL,
      result      jsonb NOT NULL,
      computed_ms integer NOT NULL
    )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE IF EXISTS plan_requests`.execute(db);
}
