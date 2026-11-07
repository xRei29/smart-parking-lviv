import type { FastifyRequest, preHandlerAsyncHookHandler } from "fastify";
import { ApiError } from "../../errors.js";
import type { Role } from "./repo.js";
import type { AuthService, AuthUser } from "./service.js";

declare module "fastify" {
  interface FastifyRequest {
    /** Set by `requireAuth`; null before it ran. */
    user: AuthUser | null;
  }
}

export const ACCESS_COOKIE = "sp_at";
export const REFRESH_COOKIE = "sp_rt";

/** The access token from `Authorization: Bearer` (mobile apps) or from the cookie (browser). */
export function accessTokenOf(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7).trim() || null;
  return request.cookies?.[ACCESS_COOKIE] ?? null;
}

/** Guards for protected endpoints: the role is always checked on the server. */
export function createGuards(service: AuthService) {
  const requireAuth =
    (...roles: Role[]): preHandlerAsyncHookHandler =>
    async (request: FastifyRequest) => {
      const token = accessTokenOf(request);
      const user = token ? await service.authenticate(token) : null;
      if (!user) throw new ApiError(401, "unauthorized", "Потрібно увійти");
      if (roles.length > 0 && !roles.includes(user.role)) {
        throw new ApiError(403, "forbidden", "Недостатньо прав для цієї дії");
      }
      request.user = user;
    };
  return { requireAuth };
}
