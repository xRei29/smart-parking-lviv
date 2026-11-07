import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiError } from "../../errors.js";
import type { createGuards } from "../auth/guard.js";
import type { PayOutcome, PaymentsService } from "./service.js";

const bodySchema = z.object({
  targetType: z.literal("session"),
  targetId: z.number().int().positive(),
  cardToken: z.string().min(1).max(100).optional(),
});

/** The client generates the key (for example a UUID) once per payment attempt. */
const keySchema = z
  .string()
  .min(8)
  .max(100)
  .regex(/^[A-Za-z0-9._:-]+$/);

/** The idempotency key of a payment request; a missing or malformed one is a client error. */
export function idempotencyKeyOf(request: FastifyRequest): string {
  const key = keySchema.safeParse(request.headers["x-idempotency-key"]);
  if (!key.success) {
    throw new ApiError(
      400,
      "idempotency_key_required",
      "Потрібен заголовок X-Idempotency-Key (8–100 символів: літери, цифри, . _ : -)",
    );
  }
  return key.data;
}

/** 201 for a new payment, 200 for a replay, 402 for a declined one (also when replayed). */
export function sendPaymentOutcome(reply: FastifyReply, { payment, replay }: PayOutcome) {
  if (replay) reply.header("idempotent-replay", "true");
  const status = payment.status === "FAILED" ? 402 : replay ? 200 : 201;
  return reply.code(status).send({ payment });
}

export function registerPaymentsRoutes(
  app: FastifyInstance,
  service: PaymentsService,
  guards: ReturnType<typeof createGuards>,
): void {
  const driverOnly = { preHandler: guards.requireAuth("driver") };

  app.post("/payments", driverOnly, async (request, reply) => {
    const key = idempotencyKeyOf(request);
    const body = bodySchema.parse(request.body);
    return sendPaymentOutcome(reply, await service.pay(request.user!.id, body, key));
  });

  app.get("/payments", driverOnly, async (request) => ({
    payments: await service.list(request.user!.id),
  }));
}
