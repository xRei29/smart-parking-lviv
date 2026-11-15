import { createHash } from "node:crypto";
import { fineAmountDue } from "@smart-parking/domain";
import { ApiError, notFound } from "../../errors.js";
import type { PaymentGateway } from "./gateway.js";
import type { PaymentRow, PaymentsRepo } from "./repo.js";

export interface PaymentView {
  id: number;
  targetType: "session" | "fine" | "order";
  targetId: number;
  amountUah: number;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  providerRef: string | null;
  failureReason: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  /** The number of the receipt, for example SP-2026-000042. */
  receiptNo: string;
  createdAt: string;
}

export interface PayRequest {
  targetType: "session" | "fine" | "order";
  targetId: number;
  cardToken?: string | undefined;
  /** Shown on the receipt only; the provider stub gives them with the token. */
  cardBrand?: string | undefined;
  cardLast4?: string | undefined;
  /** Pay with one of the driver's saved cards instead of a new one. */
  savedCardId?: number | undefined;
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
  cardBrand: row.cardBrand,
  cardLast4: row.cardLast4,
  receiptNo: `SP-${row.createdAt.getUTCFullYear()}-${String(row.id).padStart(6, "0")}`,
  createdAt: row.createdAt.toISOString(),
});

/** Same key + same body = a repeat; same key + different body = a client mistake. */
const hashRequest = (request: PayRequest): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        request.targetType,
        request.targetId,
        request.cardToken ?? null,
        request.savedCardId ?? null,
      ]),
    )
    .digest("hex");

export function createPaymentsService(deps: {
  repo: PaymentsRepo;
  gateway: PaymentGateway;
  /** Saved cards of the driver; without it `savedCardId` is not supported. */
  cards?: {
    resolve(userId: number, id: number): Promise<{ token: string; brand: string; last4: string }>;
  };
  /** Orders for parking time; without it `order` payments are not supported. */
  orders?: {
    forPayment(userId: number, orderId: number): Promise<{ id: number; amountUah: number }>;
    /** Adds the paid time to the session (safe to call again). */
    applyPaid(orderId: number): Promise<unknown>;
  };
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
    if (request.targetType === "order") {
      if (!deps.orders) throw new ApiError(400, "invalid_request", "Замовлення не підтримуються");
      // the amount is the one the server fixed when the order was made
      return deps.orders.forPayment(userId, request.targetId);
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
    async pay(userId, input, idempotencyKey) {
      const requestHash = hashRequest(input);
      // A repeat of an earlier request is answered from storage, before anything else is checked:
      // after a successful payment the target is "already paid", yet the retry must succeed.
      const earlier = await deps.repo.findByKey(userId, idempotencyKey);
      if (earlier) return replayOf(earlier, requestHash);

      // A saved card brings its own token, brand and last 4 digits.
      let request = input;
      if (input.savedCardId !== undefined) {
        if (!deps.cards)
          throw new ApiError(400, "invalid_request", "Збережені картки не підтримуються");
        const card = await deps.cards.resolve(userId, input.savedCardId);
        request = {
          ...input,
          cardToken: card.token,
          cardBrand: card.brand as never,
          cardLast4: card.last4,
        };
      }

      const target = await resolveTarget(userId, request);
      const amountUah = target.amountUah;

      const inserted = await deps.repo.insertPending({
        userId,
        targetType: request.targetType,
        targetId: target.id,
        amountUah,
        idempotencyKey,
        requestHash,
        cardBrand: request.cardBrand ?? null,
        cardLast4: request.cardLast4 ?? null,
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
      // Paid parking time is added to the session right away; if this step fails, the order is
      // finished the next time the driver's sessions are read (nothing is lost).
      if (finished.status === "SUCCEEDED" && finished.targetType === "order") {
        await deps.orders?.applyPaid(finished.targetId).catch(() => undefined);
      }
      return { payment: present(finished), replay: false };
    },

    async list(userId) {
      return (await deps.repo.list(userId)).map(present);
    },
  };
}
