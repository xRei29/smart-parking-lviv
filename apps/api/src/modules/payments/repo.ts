import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export type PaymentStatus = "PENDING" | "SUCCEEDED" | "FAILED";

export interface PaymentRow {
  id: number;
  userId: number;
  targetType: "session" | "fine" | "order";
  targetId: number;
  amountUah: number;
  status: PaymentStatus;
  idempotencyKey: string;
  requestHash: string;
  providerRef: string | null;
  failureReason: string | null;
  /** Brand and last 4 digits of the card (never the number). */
  cardBrand: string | null;
  cardLast4: string | null;
  createdAt: Date;
}

export interface SessionTarget {
  id: number;
  status: "ACTIVE" | "COMPLETED";
  feeUah: number | null;
}

/** A fine of one of the user's vehicles. `amountUah` is the full amount (the discount comes later). */
export interface FineTarget {
  id: number;
  status: "ISSUED" | "PAID";
  amountUah: number;
  issuedAt: Date;
}

export type InsertResult =
  | { status: "created"; payment: PaymentRow }
  /** The same user already used this key: the stored payment is returned. */
  | { status: "key_exists"; payment: PaymentRow }
  /** This target already has a payment in progress or paid (under another key). */
  | { status: "target_busy" };

export interface PaymentsRepo {
  /** The user's own session, or null (someone else's session looks missing). */
  findSession(userId: number, sessionId: number): Promise<SessionTarget | null>;
  /** The payment this user already made with this key, if any. */
  findByKey(userId: number, idempotencyKey: string): Promise<PaymentRow | null>;
  /** A fine of a vehicle the user owns, or null. */
  findFine(userId: number, fineId: number): Promise<FineTarget | null>;
  insertPending(input: {
    userId: number;
    targetType: "session" | "fine" | "order";
    targetId: number;
    amountUah: number;
    idempotencyKey: string;
    requestHash: string;
    cardBrand?: string | null;
    cardLast4?: string | null;
  }): Promise<InsertResult>;
  finish(
    id: number,
    result: { status: "SUCCEEDED" | "FAILED"; providerRef?: string; failureReason?: string },
  ): Promise<PaymentRow>;
  list(userId: number): Promise<PaymentRow[]>;
}

interface RawPayment {
  id: string;
  user_id: string;
  target_type: "session" | "fine" | "order";
  target_id: string;
  amount_uah: string;
  status: PaymentStatus;
  idempotency_key: string;
  request_hash: string;
  provider_ref: string | null;
  failure_reason: string | null;
  card_brand: string | null;
  card_last4: string | null;
  created_at: Date;
}

const COLUMNS = sql`
  id::text AS id, user_id::text AS user_id, target_type, target_id::text AS target_id,
  amount_uah, status, idempotency_key, request_hash, provider_ref, failure_reason,
  card_brand, card_last4, created_at
`;

const toPayment = (r: RawPayment): PaymentRow => ({
  id: Number(r.id),
  userId: Number(r.user_id),
  targetType: r.target_type,
  targetId: Number(r.target_id),
  amountUah: Number(r.amount_uah),
  status: r.status,
  idempotencyKey: r.idempotency_key,
  requestHash: r.request_hash,
  providerRef: r.provider_ref,
  failureReason: r.failure_reason,
  cardBrand: r.card_brand,
  cardLast4: r.card_last4,
  createdAt: r.created_at,
});

/** Name of the constraint a unique violation came from, if the error is one. */
function uniqueViolationOf(error: unknown): string | null {
  const e = error as { code?: string; constraint?: string };
  return e?.code === "23505" ? (e.constraint ?? "") : null;
}

export function createPaymentsRepo(db: Kysely<Database>): PaymentsRepo {
  return {
    async findSession(userId, sessionId) {
      const result = await sql<{ id: string; status: "ACTIVE" | "COMPLETED"; fee: string | null }>`
        SELECT id::text AS id, status, fee_uah AS fee FROM parking_sessions
        WHERE id = ${sessionId} AND user_id = ${userId}`.execute(db);
      const r = result.rows[0];
      return r
        ? { id: Number(r.id), status: r.status, feeUah: r.fee === null ? null : Number(r.fee) }
        : null;
    },

    async findByKey(userId, idempotencyKey) {
      const result = await sql<RawPayment>`
        SELECT ${COLUMNS} FROM payments
        WHERE user_id = ${userId} AND idempotency_key = ${idempotencyKey}`.execute(db);
      return result.rows[0] ? toPayment(result.rows[0]) : null;
    },

    async findFine(userId, fineId) {
      const result = await sql<{
        id: string;
        status: "ISSUED" | "PAID";
        amount: string;
        issued_at: Date;
      }>`
        SELECT f.id::text AS id, f.status, f.amount_uah AS amount, f.issued_at
        FROM fines f
        JOIN user_vehicles uv ON uv.vehicle_id = f.vehicle_id AND uv.user_id = ${userId}
        WHERE f.id = ${fineId}`.execute(db);
      const r = result.rows[0];
      return r
        ? { id: Number(r.id), status: r.status, amountUah: Number(r.amount), issuedAt: r.issued_at }
        : null;
    },

    async insertPending(input) {
      try {
        const inserted = await sql<RawPayment>`
          INSERT INTO payments (user_id, target_type, target_id, amount_uah, status,
                                idempotency_key, request_hash, card_brand, card_last4)
          VALUES (${input.userId}, ${input.targetType}, ${input.targetId}, ${input.amountUah},
                  'PENDING', ${input.idempotencyKey}, ${input.requestHash},
                  ${input.cardBrand ?? null}, ${input.cardLast4 ?? null})
          ON CONFLICT ON CONSTRAINT payments_idempotency_uq DO NOTHING
          RETURNING ${COLUMNS}`.execute(db);
        if (inserted.rows[0]) return { status: "created", payment: toPayment(inserted.rows[0]) };
        const existing = await sql<RawPayment>`
          SELECT ${COLUMNS} FROM payments
          WHERE user_id = ${input.userId} AND idempotency_key = ${input.idempotencyKey}`.execute(
          db,
        );
        return { status: "key_exists", payment: toPayment(existing.rows[0]!) };
      } catch (error) {
        // Another key already holds a live payment for this target.
        if (uniqueViolationOf(error) === "payments_one_live_per_target_ix") {
          return { status: "target_busy" };
        }
        throw error;
      }
    },

    async finish(id, { status, providerRef, failureReason }) {
      // One transaction: a paid fine is marked PAID together with its payment.
      return db.transaction().execute(async (trx) => {
        const result = await sql<RawPayment>`
          UPDATE payments
          SET status = ${status}, provider_ref = ${providerRef ?? null},
              failure_reason = ${failureReason ?? null}, updated_at = now()
          WHERE id = ${id} RETURNING ${COLUMNS}`.execute(trx);
        const payment = toPayment(result.rows[0]!);
        if (status === "SUCCEEDED" && payment.targetType === "fine") {
          await sql`UPDATE fines SET status = 'PAID' WHERE id = ${payment.targetId}`.execute(trx);
        }
        return payment;
      });
    },

    async list(userId) {
      const result = await sql<RawPayment>`
        SELECT ${COLUMNS} FROM payments WHERE user_id = ${userId}
        ORDER BY created_at DESC, id DESC`.execute(db);
      return result.rows.map(toPayment);
    },
  };
}
