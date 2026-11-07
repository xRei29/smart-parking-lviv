import { createHash } from "node:crypto";
import { fineAmountDue } from "@smart-parking/domain";
import { ApiError, notFound } from "../../errors.js";
import type { PaymentGateway } from "./gateway.js";
import type { PaymentRow, PaymentsRepo } from "./repo.js";

export interface PaymentView {
  id: number;
  targetType: "session" | "fine";
  targetId: number;
  amountUah: number;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  providerRef: string | null;
  failureReason: string | null;
  createdAt: string;
}

export interface PayRequest {
  targetType: "session" | "fine";
  targetId: number;
  cardToken?: string | undefined;
}

export interface PayOutcome {
  payment: PaymentView;
  /** True when the answer is a stored one: the same key was used before. */
  replay: boolean;
}

export interface PaymentsService {
  pay(userId: number, request: PayRequest, idempotencyKey: string): Promise<PayOutcome>;
  list(userId: number): Promise<PaymentView[]>;
}

const present = (row: PaymentRow): PaymentView => ({
  id: row.id,
  targetType: row.targetType,
  targetId: row.targetId,
  amountUah: row.amountUah,
  status: row.status,
  providerRef: row.providerRef,
  failureReason: row.failureReason,
  createdAt: row.createdAt.toISOString(),
});

/** Same key + same body = a repeat; same key + different body = a client mistake. */
const hashRequest = (request: PayRequest): string =>
  createHash("sha256")
    .update(JSON.stringify([request.targetType, request.targetId, request.cardToken ?? null]))
    .digest("hex");

export function createPaymentsService(deps: {
  repo: PaymentsRepo;
  gateway: PaymentGateway;
  now?: () => Date;
}): PaymentsService {
  const now = deps.now ?? (() => new Date());

  /** What is being paid for and how much: always decided by the server. */
  async function resolveTarget(
    userId: number,
    request: PayRequest,
  ): Promise<{ id: number; amountUah: number }> {
    if (request.targetType === "fine") {
      const fine = await deps.repo.findFine(userId, request.targetId);
      if (!fine) throw notFound("Штраф");
      if (fine.status === "PAID") {
        throw new ApiError(409, "already_paid", "Цей штраф уже сплачено");
      }
      // The 50% discount applies for the first 10 days after the fine was issued.
      return { id: fine.id, amountUah: fineAmountDue(fine, now()).amountUah };
    }
    const session = await deps.repo.findSession(userId, request.targetId);
    if (!session) throw notFound("Сесію");
    if (session.status === "ACTIVE") {
      throw new ApiError(409, "session_active", "Спершу зупиніть паркувальну сесію");
    }
    const amountUah = session.feeUah ?? 0;
    if (amountUah <= 0) {
      throw new ApiError(422, "nothing_to_pay", "За цю сесію платити не потрібно");
    }
    return { id: session.id, amountUah };
  }

  /** The stored answer for a repeated key; a different request under the same key is an error. */
  function replayOf(stored: PaymentRow, requestHash: string): PayOutcome {
    if (stored.requestHash !== requestHash) {
      throw new ApiError(
        422,
        "idempotency_key_reuse",
        "Цей ключ ідемпотентності вже використано з іншим запитом",
      );
    }
    if (stored.status === "PENDING") {
      throw new ApiError(409, "payment_in_progress", "Платіж ще обробляється, повторіть пізніше");
    }
    return { payment: present(stored), replay: true };
  }

  return {
    async pay(userId, request, idempotencyKey) {
      const requestHash = hashRequest(request);
      // A repeat of an earlier request is answered from storage, before anything else is checked:
      // after a successful payment the target is "already paid", yet the retry must succeed.
      const earlier = await deps.repo.findByKey(userId, idempotencyKey);
      if (earlier) return replayOf(earlier, requestHash);

      const target = await resolveTarget(userId, request);
      const amountUah = target.amountUah;

      const inserted = await deps.repo.insertPending({
        userId,
        targetType: request.targetType,
        targetId: target.id,
        amountUah,
        idempotencyKey,
        requestHash,
      });

      if (inserted.status === "target_busy") {
        throw new ApiError(
          409,
          "already_paid",
          "За цей об'єкт вже є платіж (оплачено або в обробці)",
        );
      }

      if (inserted.status === "key_exists") return replayOf(inserted.payment, requestHash);

      // A new payment: the money moves exactly here, once per (user, key).
      let finished: PaymentRow;
      try {
        const charge = await deps.gateway.charge({
          amountUah,
          reference: String(inserted.payment.id),
          cardToken: request.cardToken,
        });
        finished =
          charge.status === "succeeded"
            ? await deps.repo.finish(inserted.payment.id, {
                status: "SUCCEEDED",
                providerRef: charge.providerRef,
              })
            : await deps.repo.finish(inserted.payment.id, {
                status: "FAILED",
                failureReason: charge.reason,
              });
      } catch {
        finished = await deps.repo.finish(inserted.payment.id, {
          status: "FAILED",
          failureReason: "gateway_error",
        });
      }
      return { payment: present(finished), replay: false };
    },

    async list(userId) {
      return (await deps.repo.list(userId)).map(present);
    },
  };
}
