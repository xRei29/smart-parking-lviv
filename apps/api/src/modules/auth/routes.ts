import cookie from "@fastify/cookie";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { ApiError } from "../../errors.js";
import { ACCESS_COOKIE, createGuards, REFRESH_COOKIE } from "./guard.js";
import { ACCESS_TTL_SEC, REFRESH_TTL_SEC, type AuthService, type Session } from "./service.js";

const loginBody = z.object({
  role: z.enum(["driver", "inspector", "admin"]),
  password: z.string().max(200).optional(),
});

const refreshBody = z.object({ refreshToken: z.string().min(10).max(200).optional() }).default({});

/** Login attempts are limited per IP (PLAN section 10). */
export const AUTH_RATE_LIMIT = { max: 20, timeWindow: "1 minute" };

export async function registerAuthRoutes(
  app: FastifyInstance,
  service: AuthService,
  options: { secureCookies: boolean },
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

  app.post(
    "/auth/demo-login",
    { config: { rateLimit: AUTH_RATE_LIMIT } },
    async (request, reply) => {
      const body = loginBody.parse(request.body);
      return respond(reply, await service.demoLogin(body.role, body.password));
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
