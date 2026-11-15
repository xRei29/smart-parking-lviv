import { ApiError, notFound } from "../../errors.js";
import type { SessionsRepo } from "../sessions/repo.js";
import type { Quote, SessionsService } from "../sessions/service.js";
import type { OrderRow, OrdersRepo } from "./repo.js";

/** The shortest and the longest time a driver can buy at once, and the step between them. */
export const MIN_ORDER_MIN = 30;
export const MAX_ORDER_MIN = 12 * 60;
export const ORDER_STEP_MIN = 30;
/** The price of an order is fixed for this long; after that the driver orders again. */
export const ORDER_TTL_MS = 15 * 60_000;

export interface OrderView {
  id: number;
  status: "PENDING" | "PAID" | "CANCELLED";
  site: { id: number; name: string };
  durationMin: number;
  amountUah: number;
  expiresAt: string;
  /** The session that holds the time: the extended one now, or the new one after the payment. */
  sessionId: number | null;
  /** What is bought, split into paid and free stretches (only in the answer that makes an order). */
  quote?: Quote;
}

export interface OrdersService {
  /** Prices a new session. The server decides the amount; the client only names the duration. */
  create(
    userId: number,
    input: { siteId: number; vehicleId?: number | undefined; durationMin: number },
  ): Promise<OrderView>;
  /** Prices more time for a running session (counted from its end, or from now if it is over). */
  extend(userId: number, sessionId: number, durationMin: number): Promise<OrderView>;
  get(userId: number, orderId: number): Promise<OrderView>;
  /** For the payment service: what the order costs, if the driver can pay it now. */
  forPayment(userId: number, orderId: number): Promise<{ id: number; amountUah: number }>;
  /** After a successful payment: the time is added to the session (once). */
  applyPaid(orderId: number): Promise<number | null>;
  /** Adds the time of orders that were paid but not applied (for example after a crash). */
  reconcile(userId: number): Promise<void>;
}

const present = (row: OrderRow, quote?: Quote): OrderView => ({
  id: row.id,
  status: row.status,
  site: { id: row.siteId, name: row.siteName },
  durationMin: row.durationMin,
  amountUah: row.amountUah,
  expiresAt: row.expiresAt.toISOString(),
  sessionId: row.sessionId,
  ...(quote ? { quote } : {}),
});

function checkDuration(durationMin: number): void {
  if (
    !Number.isInteger(durationMin) ||
    durationMin < MIN_ORDER_MIN ||
    durationMin > MAX_ORDER_MIN ||
    durationMin % ORDER_STEP_MIN !== 0
  ) {
    throw new ApiError(
      400,
      "invalid_duration",
      `Час паркування: від ${MIN_ORDER_MIN} хв до ${MAX_ORDER_MIN / 60} год, кроком ${ORDER_STEP_MIN} хв`,
    );
  }
}

export function createOrdersService(deps: {
  repo: OrdersRepo;
  sessionsRepo: SessionsRepo;
  /** Prices a stay with the same rules as the quote endpoint (tariff, holidays, rounding). */
  quote: SessionsService["quote"];
  now?: () => Date;
}): OrdersService {
  const now = deps.now ?? (() => new Date());

  function requirePayable(quote: Quote): number {
    if (quote.feeUah <= 0) {
      throw new ApiError(422, "nothing_to_pay", "Цей час безкоштовний: платити не потрібно");
    }
    return quote.feeUah;
  }

  return {
    async create(userId, { siteId, vehicleId, durationMin }) {
      checkDuration(durationMin);
      const { quote } = await deps.quote({ siteId, durationMin });
      const site = await deps.sessionsRepo.findSite(siteId);
      if (quote.maxStayMin !== null && durationMin > quote.maxStayMin) {
        throw new ApiError(
          422,
          "max_stay_exceeded",
          `На цьому майданчику можна стояти не більше ${quote.maxStayMin} хв`,
        );
      }
      const amountUah = requirePayable(quote);

      const resolved = await deps.sessionsRepo.resolveVehicle(userId, vehicleId);
      if (resolved === null) {
        if (vehicleId !== undefined) throw notFound("Авто");
        throw new ApiError(409, "no_vehicle", "Спершу додайте авто в гараж і виберіть активне");
      }
      // A running paid session of this car is extended, not started a second time.
      const running = (await deps.sessionsRepo.listActive(userId)).find(
        (s) => s.vehicleId === resolved && s.paidUntil !== null && s.paidUntil > now(),
      );
      if (running) {
        throw new ApiError(
          409,
          "session_active",
          "Для цього авто вже оплачено паркування: подовжте його",
        );
      }

      const row = await deps.repo.create({
        userId,
        vehicleId: resolved,
        siteId: site!.siteId,
        sessionId: null,
        durationMin,
        amountUah,
        expiresAt: new Date(now().getTime() + ORDER_TTL_MS),
      });
      return present(row, quote);
    },

    async extend(userId, sessionId, durationMin) {
      checkDuration(durationMin);
      const session = await deps.sessionsRepo.get(sessionId);
      // Someone else's session looks like a missing one.
      if (!session || session.userId !== userId) throw notFound("Сесію");
      if (session.status !== "ACTIVE" || !session.paidUntil) {
        throw new ApiError(409, "session_completed", "Сесію завершено: оформіть нове паркування");
      }
      // The new time starts when the paid time ends, or now if it has already run out.
      const from = new Date(Math.max(session.paidUntil.getTime(), now().getTime()));
      const { quote } = await deps.quote({ siteId: session.siteId, durationMin, startAt: from });
      const totalMin =
        (from.getTime() + durationMin * 60_000 - session.startedAt.getTime()) / 60_000;
      if (quote.maxStayMin !== null && totalMin > quote.maxStayMin) {
        throw new ApiError(
          422,
          "max_stay_exceeded",
          `На цьому майданчику можна стояти не більше ${quote.maxStayMin} хв`,
        );
      }
      const amountUah = requirePayable(quote);
      const row = await deps.repo.create({
        userId,
        vehicleId: session.vehicleId,
        siteId: session.siteId,
        sessionId: session.id,
        durationMin,
        amountUah,
        expiresAt: new Date(now().getTime() + ORDER_TTL_MS),
      });
      return present(row, quote);
    },

    async get(userId, orderId) {
      await this.reconcile(userId);
      const row = await deps.repo.get(orderId);
      if (!row || row.userId !== userId) throw notFound("Замовлення");
      return present(row);
    },

    async forPayment(userId, orderId) {
      const row = await deps.repo.get(orderId);
      if (!row || row.userId !== userId) throw notFound("Замовлення");
      if (row.status === "PAID") {
        throw new ApiError(409, "already_paid", "Це замовлення вже сплачено");
      }
      if (row.status === "CANCELLED" || row.expiresAt.getTime() < now().getTime()) {
        throw new ApiError(
          409,
          "order_expired",
          "Ціна застаріла: виберіть час і оформіть замовлення знову",
        );
      }
      return { id: row.id, amountUah: row.amountUah };
    },

    applyPaid: (orderId) => deps.repo.applyPaid(orderId, now()),

    async reconcile(userId) {
      for (const id of await deps.repo.unappliedPaid(userId)) {
        await deps.repo.applyPaid(id, now());
      }
    },
  };
}
