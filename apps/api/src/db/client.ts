import { Kysely, PostgresDialect, sql } from "kysely";
import pg from "pg";

// Table types will be added here together with the migrations that create them.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Database {}

export function createDb(connectionString: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: 10 }) }),
  });
}

/** Resolves if the database answers a trivial query, rejects otherwise. */
export async function pingDb(db: Kysely<Database>): Promise<void> {
  await sql`select 1`.execute(db);
}
