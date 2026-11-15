import { createHash, randomBytes } from "node:crypto";
import { hash as hashPassword, verify as verifyPassword } from "@node-rs/argon2";
import { jwtVerify, SignJWT } from "jose";
import { ApiError } from "../../errors.js";
import type { DataProtector } from "../../security/crypto.js";
import type { AuthRepo, Role, UserRow } from "./repo.js";
import { hashRecoveryCode, verifyTotp } from "./totp.js";

export const ACCESS_TTL_SEC = 15 * 60;
export const CHALLENGE_TTL_SEC = 5 * 60;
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

/** The password was right, but the account has two-factor sign-in: a code is still needed. */
export interface TwoFactorChallenge {
  requires2fa: true;
  /** A short-lived token that only `verifyTwoFactor` accepts. */
  challengeToken: string;
}

export type LoginResult = Session | TwoFactorChallenge;

export const isChallenge = (result: LoginResult): result is TwoFactorChallenge =>
  "requires2fa" in result;

export interface AuthService {
  demoLogin(role: Role, password: string | undefined): Promise<LoginResult>;
  /** The second step: the code from the authenticator app (or a recovery code). */
  verifyTwoFactor(challengeToken: string, code: string): Promise<Session>;
  /** A new driver account (e-mail + password); signs the new driver in. */
  register(input: { email: string; name: string; password: string }): Promise<Session>;
  /** Sign-in by login (the e-mail of a driver) and password; a password is always required. */
  passwordLogin(login: string, password: string): Promise<LoginResult>;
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

  /** Staff with two-factor sign-in get a challenge instead of a session. */
  async function afterPassword(row: UserRow): Promise<LoginResult> {
    if (row.role !== "driver" && (await deps.repo.getTwoFactor(row.id)).enabled) {
      const issuedAt = Math.floor(now().getTime() / 1000);
      const challengeToken = await new SignJWT({ purpose: "2fa" })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(String(row.id))
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + CHALLENGE_TTL_SEC)
        .sign(key);
      return { requires2fa: true, challengeToken };
    }
    return issue(row);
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
      return afterPassword(row);
    },

    async register({ email, name, password }) {
      const row = await deps.repo.createUser({
        login: email.trim().toLowerCase(),
        role: "driver",
        nameEnc: deps.protector.encrypt(name.trim()),
        passwordHash: await hashPassword(password),
      });
      if (!row) {
        throw new ApiError(409, "email_taken", "Акаунт із такою поштою вже існує");
      }
      return issue(row);
    },

    async passwordLogin(login, password) {
      const row = await deps.repo.findUserByLogin(login.trim().toLowerCase());
      // No account, or an account without a password (the demo driver): the same answer.
      if (!row || !row.passwordHash || !(await verifyPassword(row.passwordHash, password))) {
        throw invalidCredentials();
      }
      return afterPassword(row);
    },

    async verifyTwoFactor(challengeToken, code) {
      let userId: number;
      try {
        const { payload } = await jwtVerify(challengeToken, key, {
          algorithms: ["HS256"],
          currentDate: now(),
        });
        if (payload.purpose !== "2fa") throw new Error("not a challenge");
        userId = Number(payload.sub);
      } catch {
        throw new ApiError(401, "challenge_expired", "Час підтвердження минув, увійдіть знову");
      }
      const row = await deps.repo.findUserById(userId);
      const state = row ? await deps.repo.getTwoFactor(userId) : null;
      if (!row || !state?.enabled || !state.secretEnc) {
        throw new ApiError(401, "challenge_expired", "Час підтвердження минув, увійдіть знову");
      }
      const secret = deps.protector.decrypt(state.secretEnc);
      const ok =
        verifyTotp(secret, code.replace(/\s+/g, ""), now()) ||
        (await deps.repo.consumeRecoveryCode(userId, hashRecoveryCode(code)));
      if (!ok) throw new ApiError(401, "invalid_code", "Невірний код");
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
        // the short token of the first sign-in step is not a session
        if (payload.purpose !== undefined) return null;
        const row = await deps.repo.findUserById(Number(payload.sub));
        return row ? toAuthUser(row) : null;
      } catch {
        return null;
      }
    },
  };
}
