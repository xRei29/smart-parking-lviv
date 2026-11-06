import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";

/** Every API error has the same shape: { code, message, details }. */
export interface ApiErrorBody {
  code: string;
  message: string;
  details: unknown;
}

export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details: unknown = null,
  ) {
    super(message);
  }
}

export const notFound = (what: string): ApiError =>
  new ApiError(404, "not_found", `${what} не знайдено`);

export function registerErrorHandlers(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    const body: ApiErrorBody = {
      code: "not_found",
      message: `Маршрут ${request.method} ${request.url} не існує`,
      details: null,
    };
    return reply.code(404).send(body);
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      const body: ApiErrorBody = {
        code: error.code,
        message: error.message,
        details: error.details,
      };
      return reply.code(error.statusCode).send(body);
    }
    if (error instanceof ZodError) {
      const body: ApiErrorBody = {
        code: "invalid_request",
        message: "Некоректні параметри запиту",
        details: error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      };
      return reply.code(400).send(body);
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) {
      const body: ApiErrorBody = {
        code: "bad_request",
        message: (error as Error).message,
        details: null,
      };
      return reply.code(status).send(body);
    }
    app.log.error(error);
    const body: ApiErrorBody = {
      code: "internal_error",
      message: "Внутрішня помилка сервера",
      details: null,
    };
    return reply.code(500).send(body);
  });
}
