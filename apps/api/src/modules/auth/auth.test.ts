import { hash } from "@node-rs/argon2";
import { SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { DataProtector } from "../../security/crypto.js";
import { createGuards } from "./guard.js";
import { currentCode, verifyTotp } from "./totp.js";
import { createTwoFactorService } from "./twoFactor.js";
import type { AuthRepo, Role, UserRow } from "./repo.js";
import { ACCESS_TTL_SEC, createAuthService } from "./service.js";
import { seedDemoUsers } from "./seedUsers.js";

const protector = new DataProtector("ab".repeat(32), "s".repeat(32));
const JWT_SECRET = "j".repeat(32);

/** In-memory repository: the same rules as the SQL (one-time refresh tokens, expiry). */
function memoryRepo(users: UserRow[]) {
  const tokens = new Map<string, { userId: number; expiresAt: Date; revoked: boolean }>();
  const twoFactor = new Map<number, { secretEnc: string | null; enabled: boolean }>();
  const recovery = new Map<number, Set<string>>();
  const repo: AuthRepo = {
    findUserByLogin: async (login) => users.find((u) => u.login === login) ?? null,
    findUserById: async (id) => users.find((u) => u.id === id) ?? null,
    saveRefreshToken: async ({ userId, tokenHash, expiresAt }) => {
      tokens.set(tokenHash, { userId, expiresAt, revoked: false });
    },
    consumeRefreshToken: async (tokenHash, now) => {
      const token = tokens.get(tokenHash);
      if (!token || token.revoked || token.expiresAt <= now) return null;
      token.revoked = true;
      return token.userId;
    },
    revokeRefreshToken: async (tokenHash) => {
      const token = tokens.get(tokenHash);
      if (token) token.revoked = true;
    },
    getTwoFactor: async (userId) => twoFactor.get(userId) ?? { secretEnc: null, enabled: false },
    setTwoFactor: async (userId, state) => void twoFactor.set(userId, state),
    replaceRecoveryCodes: async (userId, hashes) => void recovery.set(userId, new Set(hashes)),
    consumeRecoveryCode: async (userId, hash) => recovery.get(userId)?.delete(hash) ?? false,
    createUser: async (user) => {
      if (users.some((u) => u.login === user.login)) return null;
      const row = { id: users.length + 1, ...user };
      users.push(row);
      return row;
    },
    upsertUser: async (user) => {
      const row = {
        id: users.length + 1,
        login: user.login,
        role: user.role,
        nameEnc: user.nameEnc,
        passwordHash: user.passwordHash,
      };
      const index = users.findIndex((u) => u.login === user.login);
      if (index >= 0) users[index] = { ...row, id: users[index]!.id };
      else users.push(row);
    },
  };
  return { repo, tokens };
}

let inspectorHash: string;
beforeAll(async () => {
  inspectorHash = await hash("inspector-pass-1");
});

function users(): UserRow[] {
  return [
    {
      id: 1,
      login: "driver",
      role: "driver",
      nameEnc: protector.encrypt("Демо-водій"),
      passwordHash: null,
    },
    {
      id: 2,
      login: "inspector",
      role: "inspector",
      nameEnc: protector.encrypt("Демо-інспектор"),
      passwordHash: inspectorHash,
    },
  ];
}

async function setup(clock: { now: Date } = { now: new Date("2026-11-09T10:00:00Z") }) {
  const { repo } = memoryRepo(users());
  const service = createAuthService({
    repo,
    protector,
    jwtSecret: JWT_SECRET,
    now: () => clock.now,
  });
  const app = await buildApp({ corsOrigins: [], checkDb: async () => undefined, auth: service });
  const guards = createGuards(service);
  app.get("/inspector-only", { preHandler: guards.requireAuth("inspector") }, async () => ({
    ok: true,
  }));
  return { app, service, clock };
}

const login = (app: Awaited<ReturnType<typeof setup>>["app"], role: Role, password?: string) =>
  app.inject({ method: "POST", url: "/auth/demo-login", payload: { role, password } });

describe("demo login", () => {
  it("signs the driver in without a password: tokens in the body and httpOnly cookies", async () => {
    const { app } = await setup();
    const res = await login(app, "driver");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.user).toEqual({ id: 1, role: "driver", name: "Демо-водій" });
    expect(body.accessToken).toBeTruthy();
    expect(body.refreshToken).toBeTruthy();
    expect(body.expiresIn).toBe(ACCESS_TTL_SEC);
    const cookies = res.headers["set-cookie"] as string[];
    expect(cookies.some((c) => c.startsWith("sp_at=") && /HttpOnly/i.test(c))).toBe(true);
    expect(cookies.some((c) => c.startsWith("sp_rt=") && /HttpOnly/i.test(c))).toBe(true);
  });

  it("checks the inspector password", async () => {
    const { app } = await setup();
    const wrong = await login(app, "inspector", "nope");
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().code).toBe("invalid_credentials");
    expect((await login(app, "inspector")).statusCode).toBe(401);
    expect((await login(app, "inspector", "inspector-pass-1")).statusCode).toBe(200);
  });

  it("treats an account that does not exist like a wrong password", async () => {
    const { app } = await setup();
    const res = await login(app, "admin", "whatever");
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe("invalid_credentials");
  });

  it("rejects an invalid role", async () => {
    const { app } = await setup();
    const res = await app.inject({
      method: "POST",
      url: "/auth/demo-login",
      payload: { role: "root" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("limits login attempts per minute", async () => {
    const { app } = await setup();
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await login(app, "inspector", "bad")).statusCode;
    expect(last).toBe(429);
  });
});

describe("access to protected endpoints", () => {
  it("accepts a Bearer token and a cookie, and rejects missing or broken tokens", async () => {
    const { app } = await setup();
    const { accessToken } = (await login(app, "driver")).json();

    const bearer = await app.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(bearer.statusCode).toBe(200);
    expect(bearer.json().user.name).toBe("Демо-водій");

    const cookie = await app.inject({ method: "GET", url: "/me", cookies: { sp_at: accessToken } });
    expect(cookie.statusCode).toBe(200);

    expect((await app.inject({ method: "GET", url: "/me" })).statusCode).toBe(401);
    const broken = await app.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: "Bearer abc.def.ghi" },
    });
    expect(broken.statusCode).toBe(401);
    expect(broken.json().code).toBe("unauthorized");
  });

  it("rejects a token signed with another key and an expired token", async () => {
    const { app, clock } = await setup();
    const forged = await new SignJWT({ role: "driver" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("1")
      .setIssuedAt(Math.floor(clock.now.getTime() / 1000))
      .setExpirationTime(Math.floor(clock.now.getTime() / 1000) + 600)
      .sign(new TextEncoder().encode("x".repeat(32)));
    const res = await app.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: `Bearer ${forged}` },
    });
    expect(res.statusCode).toBe(401);

    const { accessToken } = (await login(app, "driver")).json();
    clock.now = new Date(clock.now.getTime() + (ACCESS_TTL_SEC + 5) * 1000);
    const expired = await app.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(expired.statusCode).toBe(401);
  });

  it("checks the role on the server: a driver cannot use an inspector endpoint", async () => {
    const { app } = await setup();
    const driver = (await login(app, "driver")).json().accessToken;
    const inspector = (await login(app, "inspector", "inspector-pass-1")).json().accessToken;
    const as = (token: string) =>
      app.inject({
        method: "GET",
        url: "/inspector-only",
        headers: { authorization: `Bearer ${token}` },
      });
    const denied = await as(driver);
    expect(denied.statusCode).toBe(403);
    expect(denied.json().code).toBe("forbidden");
    expect((await as(inspector)).statusCode).toBe(200);
  });
});

describe("refresh and logout", () => {
  it("rotates the refresh token: the old one stops working", async () => {
    const { app } = await setup();
    const first = (await login(app, "driver")).json();
    const refreshed = await app.inject({
      method: "POST",
      url: "/auth/refresh",
      payload: { refreshToken: first.refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    expect(refreshed.json().refreshToken).not.toBe(first.refreshToken);

    const replay = await app.inject({
      method: "POST",
      url: "/auth/refresh",
      payload: { refreshToken: first.refreshToken },
    });
    expect(replay.statusCode).toBe(401);
    expect(replay.json().code).toBe("invalid_refresh_token");
  });

  it("takes the refresh token from the cookie when the body has none", async () => {
    const { app } = await setup();
    const first = (await login(app, "driver")).json();
    const res = await app.inject({
      method: "POST",
      url: "/auth/refresh",
      cookies: { sp_rt: first.refreshToken },
    });
    expect(res.statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/auth/refresh" })).statusCode).toBe(401);
  });

  it("refuses an expired refresh token", async () => {
    const { app, clock } = await setup();
    const first = (await login(app, "driver")).json();
    clock.now = new Date(clock.now.getTime() + 31 * 24 * 3600 * 1000);
    const res = await app.inject({
      method: "POST",
      url: "/auth/refresh",
      payload: { refreshToken: first.refreshToken },
    });
    expect(res.statusCode).toBe(401);
  });

  it("logout revokes the refresh token and clears the cookies", async () => {
    const { app } = await setup();
    const first = (await login(app, "driver")).json();
    const out = await app.inject({
      method: "POST",
      url: "/auth/logout",
      payload: { refreshToken: first.refreshToken },
    });
    expect(out.statusCode).toBe(204);
    const again = await app.inject({
      method: "POST",
      url: "/auth/refresh",
      payload: { refreshToken: first.refreshToken },
    });
    expect(again.statusCode).toBe(401);
  });
});

describe("seedDemoUsers", () => {
  it("always creates the driver, and privileged accounts only with a password", async () => {
    const list: UserRow[] = [];
    const { repo } = memoryRepo(list);
    expect(await seedDemoUsers(repo, protector, {})).toEqual(["driver"]);
    expect(list[0]!.passwordHash).toBeNull();

    const created = await seedDemoUsers(repo, protector, { inspector: "inspector-pass-1" });
    expect(created).toEqual(["driver", "inspector"]);
    const inspector = list.find((u) => u.login === "inspector")!;
    expect(inspector.passwordHash).toMatch(/^\$argon2/);
    expect(inspector.passwordHash).not.toContain("inspector-pass-1");
    expect(protector.decrypt(inspector.nameEnc)).toBe("Демо-інспектор");
  });

  it("does not turn an existing privileged account into a passwordless one", async () => {
    const list = users();
    const { repo } = memoryRepo(list);
    await seedDemoUsers(repo, protector, {}); // no inspector password: the account is untouched
    expect(list.find((u) => u.login === "inspector")!.passwordHash).toBe(inspectorHash);
  });
});

describe("registration and password sign-in", () => {
  const register = (app: Awaited<ReturnType<typeof setup>>["app"], payload: object) =>
    app.inject({ method: "POST", url: "/auth/register", payload });
  const passwordLogin = (app: Awaited<ReturnType<typeof setup>>["app"], payload: object) =>
    app.inject({ method: "POST", url: "/auth/login", payload });
  const good = { email: "Olena@Example.com", name: "Олена Коваль", password: "long-enough-1" };

  it("creates a driver, signs them in and stores only a hash of the password", async () => {
    const list = users();
    const { repo } = memoryRepo(list);
    const service = createAuthService({ repo, protector, jwtSecret: JWT_SECRET });
    const app = await buildApp({ corsOrigins: [], checkDb: async () => undefined, auth: service });

    const res = await register(app, good);
    expect(res.statusCode).toBe(201);
    expect(res.json().user).toMatchObject({ role: "driver", name: "Олена Коваль" });
    expect(res.json().accessToken).toBeTruthy();
    const row = list.find((u) => u.login === "olena@example.com")!; // e-mail is normalized
    expect(row.role).toBe("driver");
    expect(row.passwordHash).toMatch(/^\$argon2/);
    expect(row.nameEnc).not.toContain("Олена");

    // the same e-mail (any letter case) cannot be used twice
    const again = await register(app, { ...good, email: "olena@example.com" });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("email_taken");
  });

  it("validates the input", async () => {
    const { app } = await setup();
    expect((await register(app, { ...good, email: "not-an-email" })).statusCode).toBe(400);
    expect((await register(app, { ...good, password: "short" })).statusCode).toBe(400);
    expect((await register(app, { ...good, name: "О" })).statusCode).toBe(400);
  });

  it("signs in with e-mail and password, and a wrong password is refused", async () => {
    const { app } = await setup();
    await register(app, good);
    const ok = await passwordLogin(app, { login: "OLENA@example.com", password: good.password });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.role).toBe("driver");
    const wrong = await passwordLogin(app, { login: good.email, password: "wrong-password" });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().code).toBe("invalid_credentials");
    const unknown = await passwordLogin(app, {
      login: "nobody@example.com",
      password: "whatever1",
    });
    expect(unknown.statusCode).toBe(401);
  });

  it("never lets the passwordless demo driver in through the password sign-in", async () => {
    const { app } = await setup();
    const res = await passwordLogin(app, { login: "driver", password: "anything" });
    expect(res.statusCode).toBe(401);
  });

  it("limits registrations per minute", async () => {
    const { app } = await setup();
    let last = 0;
    for (let i = 0; i < 8; i++) {
      last = (await register(app, { ...good, email: `user${i}@example.com` })).statusCode;
    }
    expect(last).toBe(429);
  });
});

describe("two-factor sign-in of the staff", () => {
  // The inspector password is "inspector-pass-1"; 2FA is switched on through the service.
  async function twoFactorSetup() {
    const clock = { now: new Date("2026-11-09T10:00:00Z") };
    const { repo } = memoryRepo(users());
    const service = createAuthService({
      repo,
      protector,
      jwtSecret: JWT_SECRET,
      now: () => clock.now,
    });
    const twoFactor = createTwoFactorService({ repo, protector, now: () => clock.now });
    const app = await buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth: service,
      twoFactor,
    });
    const login = () =>
      app.inject({
        method: "POST",
        url: "/auth/demo-login",
        payload: { role: "inspector", password: "inspector-pass-1" },
      });
    // sign in without 2FA first, then switch it on
    const first = (await login()).json();
    const headers = { authorization: `Bearer ${first.accessToken}` };
    const setup = (await app.inject({ method: "POST", url: "/auth/2fa/setup", headers })).json();
    const enable = (code: string) =>
      app.inject({ method: "POST", url: "/auth/2fa/enable", headers, payload: { code } });
    return { app, clock, login, headers, setup, enable };
  }

  it("matches the test vector of RFC 6238 (so any authenticator app agrees with us)", () => {
    // the RFC secret is the ASCII text "12345678901234567890"; at 59 s the 6-digit code is 287082
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(currentCode(secret, new Date(59_000))).toBe("287082");
    expect(verifyTotp(secret, "287082", new Date(59_000))).toBe(true);
    expect(verifyTotp(secret, "287082", new Date(59_000 + 30_000))).toBe(true); // one step later
    expect(verifyTotp(secret, "287082", new Date(59_000 + 120_000))).toBe(false);
    expect(verifyTotp(secret, "12345", new Date(59_000))).toBe(false);
  });

  it("sets up with a secret and a QR link, and switches on only with a right code", async () => {
    const { clock, setup, enable } = await twoFactorSetup();
    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    expect((await enable("000000")).statusCode).toBe(400);
    const ok = await enable(currentCode(setup.secret, clock.now));
    expect(ok.statusCode).toBe(200);
    expect(ok.json().recoveryCodes).toHaveLength(8);
  });

  it("asks for a code after the password, and a session comes only with the code", async () => {
    const { clock, login, setup, enable } = await twoFactorSetup();
    await enable(currentCode(setup.secret, clock.now));

    const step1 = (await login()).json();
    expect(step1.requires2fa).toBe(true);
    expect(step1.accessToken).toBeUndefined();
    expect(step1.challengeToken).toBeTruthy();
  });

  it("the challenge token is not a session", async () => {
    const { app, clock, login, setup, enable } = await twoFactorSetup();
    await enable(currentCode(setup.secret, clock.now));
    const step1 = (await login()).json();
    const res = await app.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: `Bearer ${step1.challengeToken}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it("finishes the sign-in with the code from the app, and refuses a wrong code", async () => {
    const { app, clock, login, setup, enable } = await twoFactorSetup();
    await enable(currentCode(setup.secret, clock.now));
    const { challengeToken } = (await login()).json();
    const verify = (code: string) =>
      app.inject({ method: "POST", url: "/auth/2fa/verify", payload: { challengeToken, code } });

    const wrong = await verify("123456");
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().code).toBe("invalid_code");

    const right = await verify(currentCode(setup.secret, clock.now));
    expect(right.statusCode).toBe(200);
    expect(right.json().user).toMatchObject({ role: "inspector" });
    expect(right.json().accessToken).toBeTruthy();
  });

  it("the challenge expires after 5 minutes", async () => {
    const { app, clock, login, setup, enable } = await twoFactorSetup();
    await enable(currentCode(setup.secret, clock.now));
    const { challengeToken } = (await login()).json();
    clock.now = new Date(clock.now.getTime() + 6 * 60_000);
    const res = await app.inject({
      method: "POST",
      url: "/auth/2fa/verify",
      payload: { challengeToken, code: currentCode(setup.secret, clock.now) },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe("challenge_expired");
  });

  it("a recovery code works once", async () => {
    const { app, clock, login, setup, enable } = await twoFactorSetup();
    const recovery: string[] = (await enable(currentCode(setup.secret, clock.now))).json()
      .recoveryCodes;
    const useCode = async (code: string) => {
      const { challengeToken } = (await login()).json();
      return app.inject({
        method: "POST",
        url: "/auth/2fa/verify",
        payload: { challengeToken, code },
      });
    };
    expect((await useCode(recovery[0]!)).statusCode).toBe(200);
    expect((await useCode(recovery[0]!)).statusCode).toBe(401); // used already
    expect((await useCode(recovery[1]!.toUpperCase())).statusCode).toBe(200); // case does not matter
  });

  it("switches off with a valid code, and then the password alone is enough", async () => {
    const { app, clock, login, headers, setup, enable } = await twoFactorSetup();
    await enable(currentCode(setup.secret, clock.now));
    const off = await app.inject({
      method: "POST",
      url: "/auth/2fa/disable",
      headers,
      payload: { code: "000000" },
    });
    expect(off.statusCode).toBe(400);
    const ok = await app.inject({
      method: "POST",
      url: "/auth/2fa/disable",
      headers,
      payload: { code: currentCode(setup.secret, clock.now) },
    });
    expect(ok.statusCode).toBe(200);
    expect((await login()).json().accessToken).toBeTruthy();
  });

  it("the secret is stored encrypted, never as plain text", async () => {
    const clock = { now: new Date("2026-11-09T10:00:00Z") };
    const { repo } = memoryRepo(users());
    const twoFactor = createTwoFactorService({ repo, protector, now: () => clock.now });
    const { secret } = await twoFactor.start(2, "Інспектор");
    const state = await repo.getTwoFactor(2);
    expect(state.secretEnc).toBeTruthy();
    expect(state.secretEnc).not.toContain(secret);
    expect(protector.decrypt(state.secretEnc!)).toBe(secret);
  });

  it("is only for the staff: a driver cannot use the settings", async () => {
    const { repo } = memoryRepo(users());
    const service = createAuthService({ repo, protector, jwtSecret: JWT_SECRET });
    const app = await buildApp({
      corsOrigins: [],
      checkDb: async () => undefined,
      auth: service,
      twoFactor: createTwoFactorService({ repo, protector }),
    });
    const driver = (
      await app.inject({ method: "POST", url: "/auth/demo-login", payload: { role: "driver" } })
    ).json();
    const res = await app.inject({
      method: "GET",
      url: "/auth/2fa",
      headers: { authorization: `Bearer ${driver.accessToken}` },
    });
    expect(res.statusCode).toBe(403);
  });
});
