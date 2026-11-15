import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { createGuards } from "../auth/guard.js";
import { cardFields, idempotencyKeyOf, sendPaymentOutcome } from "../payments/routes.js";
import type { PaymentsService } from "../payments/service.js";
import type { FinesService } from "./service.js";

const idParams = z.object({ id: z.coerce.number().int().positive() });
const payBody = z.object(cardFields).default({});

/** The driver's fines. Paying goes through the same idempotent payment flow as sessions. */
export function registerFinesRoutes(
  app: FastifyInstance,
  fines: FinesService,
  payments: PaymentsService,
  guards: ReturnType<typeof createGuards>,
): void {
  const driverOnly = { preHandler: guards.requireAuth("driver") };

  app.get("/fines/my", driverOnly, async (request) => {
    const list = await fines.list(request.user!.id);
    return { fines: list, escalation: fines.escalation(list) };
  });

  app.post("/fines/:id/pay", driverOnly, async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const key = idempotencyKeyOf(request);
    const body = payBody.parse(request.body ?? {});
    return sendPaymentOutcome(
      reply,
      await payments.pay(
        request.user!.id,
        {
          targetType: "fine",
          targetId: id,
          cardToken: body.cardToken,
          cardBrand: body.cardBrand,
          cardLast4: body.cardLast4,
          savedCardId: body.savedCardId,
        },
        key,
      ),
    );
  });
}
