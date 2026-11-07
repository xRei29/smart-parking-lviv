import { createHash, randomBytes } from "node:crypto";
import { verify as verifyPassword } from "@node-rs/argon2";
import { jwtVerify, SignJWT } from "jose";
import { ApiError } from "../../errors.js";
import type { DataProtector } from "../../security/crypto.js";
import type { AuthRepo, Role, UserRow } from "./repo.js";

export const ACCESS_TTL_SEC = 15 * 60;
export const REFRESH_TTL_SEC = 30 * 24 * 60 * 60;

export interface AuthUser {
  id: number;
  role: Role;
  name: string;
}

export interface Session {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
}

export interface AuthService {
  demoLogin(role: Role, password: string | undefined): Promise<Session>;
  refresh(refreshToken: string): Promise<Session>;
  logout(refreshToken: string | undefined): Promise<void>;
  /** The user of a valid access token, or null. */
  authenticate(accessToken: string): Promise<AuthUser | null>;
}

export interface AuthDeps {
  repo: AuthRepo;
  protector: DataProtector;
  jwtSecret: string;
  now?: () => Date;
}

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

const invalidCredentials = () =>
  new ApiError(401, "invalid_credentials", "Невірний логін або пароль");

export function createAuthService(deps: AuthDeps): AuthService {
  const now = deps.now ?? (() => new Date());
  const key = new TextEncoder().encode(deps.jwtSecret);

  const toAuthUser = (row: UserRow): AuthUser => ({
    id: row.id,
    role: row.role,
    name: deps.protector.decrypt(row.nameEnc),
  });

  async function issue(row: UserRow): Promise<Session> {
    const issuedAt = Math.floor(now().getTime() / 1000);
    const accessToken = await new SignJWT({ role: row.role })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(String(row.id))
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + ACCESS_TTL_SEC)
      .sign(key);
    const refreshToken = randomBytes(32).toString("base64url");
    await deps.repo.saveRefreshToken({
      userId: row.id,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(now().getTime() + REFRESH_TTL_SEC * 1000),
    });
    return { user: toAuthUser(row), accessToken, refreshToken, expiresIn: ACCESS_TTL_SEC };
  }

  return {
    async demoLogin(role, password) {
      const row = await deps.repo.findUserByLogin(role);
      // An account that is not configured (no password in .env) looks like a wrong password.
      if (!row) throw invalidCredentials();
      if (row.passwordHash) {
        if (!password || !(await verifyPassword(row.passwordHash, password))) {
          throw invalidCredentials();
        }
      }
      return issue(row);
    },

    async refresh(refreshToken) {
      const userId = await deps.repo.consumeRefreshToken(sha256(refreshToken), now());
      const row = userId === null ? null : await deps.repo.findUserById(userId);
      if (!row)
        throw new ApiError(401, "invalid_refresh_token", "Сесія завершилась, увійдіть знову");
      // Rotation: the used token is dead, a new pair is issued.
      return issue(row);
    },

    async logout(refreshToken) {
      if (refreshToken) await deps.repo.revokeRefreshToken(sha256(refreshToken));
    },

    async authenticate(accessToken) {
      try {
        const { payload } = await jwtVerify(accessToken, key, {
          algorithms: ["HS256"],
          currentDate: now(),
        });
        const row = await deps.repo.findUserById(Number(payload.sub));
        return row ? toAuthUser(row) : null;
      } catch {
        return null;
      }
    },
  };
}
