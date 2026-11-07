import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export type Role = "driver" | "inspector" | "admin";

export interface UserRow {
  id: number;
  login: string;
  role: Role;
  nameEnc: string;
  passwordHash: string | null;
}

export interface AuthRepo {
  findUserByLogin(login: string): Promise<UserRow | null>;
  findUserById(id: number): Promise<UserRow | null>;
  saveRefreshToken(token: { userId: number; tokenHash: string; expiresAt: Date }): Promise<void>;
  /** Marks a valid refresh token as used and returns its user; null if unknown, used or expired. */
  consumeRefreshToken(tokenHash: string, now: Date): Promise<number | null>;
  revokeRefreshToken(tokenHash: string): Promise<void>;
  /** Creates or updates a demo account (used by the seeder). */
  upsertUser(user: {
    login: string;
    role: Role;
    nameEnc: string;
    passwordHash: string | null;
  }): Promise<void>;
}

interface RawUser {
  id: string;
  login: string;
  role: Role;
  name_enc: string;
  password_hash: string | null;
}

const toUser = (r: RawUser): UserRow => ({
  id: Number(r.id),
  login: r.login,
  role: r.role,
  nameEnc: r.name_enc,
  passwordHash: r.password_hash,
});

export function createAuthRepo(db: Kysely<Database>): AuthRepo {
  return {
    async findUserByLogin(login) {
      const result = await sql<RawUser>`
        SELECT id::text AS id, login, role, name_enc, password_hash
        FROM users WHERE login = ${login}`.execute(db);
      return result.rows[0] ? toUser(result.rows[0]) : null;
    },

    async findUserById(id) {
      const result = await sql<RawUser>`
        SELECT id::text AS id, login, role, name_enc, password_hash
        FROM users WHERE id = ${id}`.execute(db);
      return result.rows[0] ? toUser(result.rows[0]) : null;
    },

    async saveRefreshToken({ userId, tokenHash, expiresAt }) {
      await sql`
        INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
        VALUES (${userId}, ${tokenHash}, ${expiresAt})`.execute(db);
    },

    async consumeRefreshToken(tokenHash, now) {
      // One atomic statement: two parallel refreshes with the same token cannot both succeed.
      const result = await sql<{ user_id: string }>`
        UPDATE refresh_tokens SET revoked_at = ${now}
        WHERE token_hash = ${tokenHash} AND revoked_at IS NULL AND expires_at > ${now}
        RETURNING user_id::text AS user_id`.execute(db);
      return result.rows[0] ? Number(result.rows[0].user_id) : null;
    },

    async revokeRefreshToken(tokenHash) {
      await sql`
        UPDATE refresh_tokens SET revoked_at = now()
        WHERE token_hash = ${tokenHash} AND revoked_at IS NULL`.execute(db);
    },

    async upsertUser({ login, role, nameEnc, passwordHash }) {
      await sql`
        INSERT INTO users (login, role, name_enc, password_hash)
        VALUES (${login}, ${role}, ${nameEnc}, ${passwordHash})
        ON CONFLICT (login) DO UPDATE
          SET role = EXCLUDED.role, name_enc = EXCLUDED.name_enc,
              password_hash = EXCLUDED.password_hash`.execute(db);
    },
  };
}
