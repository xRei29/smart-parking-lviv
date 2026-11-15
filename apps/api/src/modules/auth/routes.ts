import cookie from "@fastify/cookie";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { ApiError } from "../../errors.js";
import { ACCESS_COOKIE, createGuards, REFRESH_COOKIE } from "./guard.js";
import type { AuditService } from "../audit/audit.js";
import {
  ACCESS_TTL_SEC,
  isChallenge,
  REFRESH_TTL_SEC,
  type AuthService,
  type LoginResult,
  type Session,
} from "./service.js";
import type { TwoFactorService } from "./twoFactor.js";

const loginBody = z.object({
  role: z.enum(["driver", "inspector", "admin"]),
  password: z.string().max(200).optional(),
});

const registerBody = z.object({
  email: z.string().trim().toLowerCase().email().max(120),
  name: z.string().trim().min(2).max(80),
  password: z.string().min(8).max(100),
});

const passwordLoginBody = z.object({
  login: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(200),
});

const verifyBody = z.object({
  challengeToken: z.string().min(10).max(2000),
  code: z.string().trim().min(6).max(40),
});
const codeBody = z.object({ code: z.string().trim().min(6).max(40) });

const refreshBody = z.object({ refreshToken: z.string().min(10).max(200).optional() }).default({});

/** Login attempts are limited per IP (PLAN section 10). */
export const AUTH_RATE_LIMIT = { max: 20, timeWindow: "1 minute" };

export async function registerAuthRoutes(
  app: FastifyInstance,
  service: AuthService,
  options: { secureCookies: boolean; twoFactor?: TwoFactorService; audit?: AuditService },
): Promise<ReturnType<typeof createGuards>> {
  await app.register(cookie);
  const guards = createGuards(service);
  const { requireAuth } = guards;
  app.decorateRequest("user", null);

  const cookieOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: options.secureCookies,
    path: "/",
  };

  /** The browser gets cookies; mobile apps read the same tokens from the JSON body. */
  function respond(reply: FastifyReply, session: Session) {
    reply.setCookie(ACCESS_COOKIE, session.accessToken, {
      ...cookieOptions,
      maxAge: ACCESS_TTL_SEC,
    });
    reply.setCookie(REFRESH_COOKIE, session.refreshToken, {
      ...cookieOptions,
      maxAge: REFRESH_TTL_SEC,
    });
    return {
      user: session.user,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresIn: session.expiresIn,
    };
  }

  /** A session, or the answer "a code is needed" for staff with two-factor sign-in. */
  function respondLogin(reply: FastifyReply, result: LoginResult) {
    if (isChallenge(result)) {
      return reply.code(200).send({ requires2fa: true, challengeToken: result.challengeToken });
    }
    if (result.user.role !== "driver") {
      void options.audit?.record({
        actorId: result.user.id,
        actorRole: result.user.role,
        action: "login.staff",
      });
    }
    return respond(reply, result);
  }

  app.post(
    "/auth/demo-login",
    { config: { rateLimit: AUTH_RATE_LIMIT } },
    async (request, reply) => {
      const body = loginBody.parse(request.body);
      try {
        return respondLogin(reply, await service.demoLogin(body.role, body.password));
      } catch (error) {
        // a failed sign-in to a staff account is worth remembering
        if (body.role !== "driver") {
          void options.audit?.record({
            actorId: null,
            actorRole: body.role,
            action: "login.failed",
            target: body.role,
          });
        }
        throw error;
      }
    },
  );

  // The second step of the staff sign-in.
  app.post(
    "/auth/2fa/verify",
    { config: { rateLimit: AUTH_RATE_LIMIT } },
    async (request, reply) => {
      const body = verifyBody.parse(request.body);
      try {
        const session = await service.verifyTwoFactor(body.challengeToken, body.code);
        void options.audit?.record({
          actorId: session.user.id,
          actorRole: session.user.role,
          action: "login.staff",
          detail: { twoFactor: true },
        });
        return respond(reply, session);
      } catch (error) {
        void options.audit?.record({ actorId: null, actorRole: null, action: "login.2fa_failed" });
        throw error;
      }
    },
  );

  if (options.twoFactor) {
    const twoFactor = options.twoFactor;
    const staffOnly = { preHandler: requireAuth("inspector", "admin") };
    const actor = (request: { user: { id: number; role: string } | null }) => ({
      actorId: request.user!.id,
      actorRole: request.user!.role,
    });

    app.get("/auth/2fa", staffOnly, async (request) => twoFactor.status(request.user!.id));

    app.post("/auth/2fa/setup", staffOnly, async (request) =>
      twoFactor.start(request.user!.id, request.user!.name),
    );

    app.post(
      "/auth/2fa/enable",
      { ...staffOnly, config: { rateLimit: AUTH_RATE_LIMIT } },
      async (request) => {
        const { code } = codeBody.parse(request.body);
        const result = await twoFactor.enable(request.user!.id, code);
        void options.audit?.record({ ...actor(request), action: "2fa.enable" });
        return result;
      },
    );

    app.post(
      "/auth/2fa/disable",
      { ...staffOnly, config: { rateLimit: AUTH_RATE_LIMIT } },
      async (request) => {
        const { code } = codeBody.parse(request.body);
        await twoFactor.disable(request.user!.id, code);
        void options.audit?.record({ ...actor(request), action: "2fa.disable" });
        return { enabled: false };
      },
    );
  }

  app.post("/auth/login", { config: { rateLimit: AUTH_RATE_LIMIT } }, async (request, reply) => {
    const body = passwordLoginBody.parse(request.body);
    return respondLogin(reply, await service.passwordLogin(body.login, body.password));
  });

  app.post(
    "/auth/register",
    { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const body = registerBody.parse(request.body);
      return respond(reply.code(201), await service.register(body));
    },
  );

  app.post("/auth/refresh", { config: { rateLimit: AUTH_RATE_LIMIT } }, async (request, reply) => {
    const body = refreshBody.parse(request.body ?? {});
    const token = body.refreshToken ?? request.cookies[REFRESH_COOKIE];
    if (!token)
      throw new ApiError(401, "invalid_refresh_token", "Сесія завершилась, увійдіть знову");
    return respond(reply, await service.refresh(token));
  });

  app.post("/auth/logout", async (request, reply) => {
    const body = refreshBody.parse(request.body ?? {});
    await service.logout(body.refreshToken ?? request.cookies[REFRESH_COOKIE]);
    reply.clearCookie(ACCESS_COOKIE, { path: "/" });
    reply.clearCookie(REFRESH_COOKIE, { path: "/" });
    return reply.code(204).send();
  });

  app.get("/me", { preHandler: requireAuth() }, async (request) => ({ user: request.user }));

  return guards;
}
