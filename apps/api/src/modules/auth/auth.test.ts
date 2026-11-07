import { hash } from "@node-rs/argon2";
import { SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { DataProtector } from "../../security/crypto.js";
import { createGuards } from "./guard.js";
import type { AuthRepo, Role, UserRow } from "./repo.js";
import { ACCESS_TTL_SEC, createAuthService } from "./service.js";
import { seedDemoUsers } from "./seedUsers.js";

const protector = new DataProtector("ab".repeat(32), "s".repeat(32));
const JWT_SECRET = "j".repeat(32);

/** In-memory repository: the same rules as the SQL (one-time refresh tokens, expiry). */
function memoryRepo(users: UserRow[]) {
  const tokens = new Map<string, { userId: number; expiresAt: Date; revoked: boolean }>();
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
