import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export interface OrderRow {
  id: number;
  userId: number;
  vehicleId: number;
  siteId: number;
  siteName: string;
  /** The session this order extends; empty for a new session until the order is paid. */
  sessionId: number | null;
  durationMin: number;
  amountUah: number;
  status: "PENDING" | "PAID" | "CANCELLED";
  expiresAt: Date;
  createdAt: Date;
  paidAt: Date | null;
  appliedAt: Date | null;
}

export interface OrdersRepo {
  create(input: {
    userId: number;
    vehicleId: number;
    siteId: number;
    sessionId: number | null;
    durationMin: number;
    amountUah: number;
    expiresAt: Date;
  }): Promise<OrderRow>;
  get(id: number): Promise<OrderRow | null>;
  /**
   * Marks the order paid and adds the paid time to a session, exactly once (a repeat does
   * nothing). Returns the id of the session that now holds the time.
   */
  applyPaid(orderId: number, now: Date): Promise<number | null>;
  /** Orders with a successful payment whose time was not added yet (a crash between the two). */
  unappliedPaid(userId: number): Promise<number[]>;
}

interface RawOrder {
  id: string;
  user_id: string;
  vehicle_id: string;
  site_id: string;
  site_name: string;
  session_id: string | null;
  duration_min: number;
  amount: string;
  status: "PENDING" | "PAID" | "CANCELLED";
  expires_at: Date;
  created_at: Date;
  paid_at: Date | null;
  applied_at: Date | null;
}

const SELECT_ORDER = sql`
  SELECT o.id::text AS id, o.user_id::text AS user_id, o.vehicle_id::text AS vehicle_id,
         o.site_id::text AS site_id, s.name AS site_name, o.session_id::text AS session_id,
         o.duration_min, o.amount_uah AS amount, o.status, o.expires_at, o.created_at,
         o.paid_at, o.applied_at
  FROM parking_orders o JOIN parking_sites s ON s.id = o.site_id
`;

const toOrder = (r: RawOrder): OrderRow => ({
  id: Number(r.id),
  userId: Number(r.user_id),
  vehicleId: Number(r.vehicle_id),
  siteId: Number(r.site_id),
  siteName: r.site_name,
  sessionId: r.session_id === null ? null : Number(r.session_id),
  durationMin: r.duration_min,
  amountUah: Number(r.amount),
  status: r.status,
  expiresAt: r.expires_at,
  createdAt: r.created_at,
  paidAt: r.paid_at,
  appliedAt: r.applied_at,
});

export function createOrdersRepo(db: Kysely<Database>): OrdersRepo {
  async function load(id: number): Promise<OrderRow | null> {
    const result = await sql<RawOrder>`${SELECT_ORDER} WHERE o.id = ${id}`.execute(db);
    return result.rows[0] ? toOrder(result.rows[0]) : null;
  }

  return {
    async create(input) {
      const inserted = await sql<{ id: string }>`
        INSERT INTO parking_orders (user_id, vehicle_id, site_id, session_id, duration_min,
                                    amount_uah, status, expires_at)
        VALUES (${input.userId}, ${input.vehicleId}, ${input.siteId}, ${input.sessionId},
                ${input.durationMin}, ${input.amountUah}, 'PENDING', ${input.expiresAt})
        RETURNING id::text AS id`.execute(db);
      return (await load(Number(inserted.rows[0]!.id)))!;
    },

    get: load,

    async applyPaid(orderId, now) {
      // (a test may already run inside a transaction, which cannot be nested)
      const run = <T>(work: (trx: Kysely<Database>) => Promise<T>): Promise<T> =>
        db.isTransaction ? work(db) : db.transaction().execute(work);
      return run(async (trx) => {
        // the row lock makes two parallel applications wait for each other
        const locked = await sql<{
          vehicle_id: string;
          user_id: string;
          site_id: string;
          session_id: string | null;
          duration_min: number;
          amount: string;
          applied_at: Date | null;
        }>`
          SELECT vehicle_id::text AS vehicle_id, user_id::text AS user_id, site_id::text AS site_id,
                 session_id::text AS session_id, duration_min, amount_uah AS amount, applied_at
          FROM parking_orders WHERE id = ${orderId} FOR UPDATE`.execute(trx);
        const order = locked.rows[0];
        if (!order) return null;
        if (order.applied_at) return order.session_id === null ? null : Number(order.session_id);

        const vehicleId = Number(order.vehicle_id);
        const amount = Number(order.amount);
        const orderedSession = order.session_id === null ? null : Number(order.session_id);

        await sql`
          UPDATE parking_orders SET status = 'PAID', paid_at = COALESCE(paid_at, ${now})
          WHERE id = ${orderId}`.execute(trx);

        // A session whose paid time ran out is over: the car may be parked again.
        await sql`
          UPDATE parking_sessions
          SET status = 'COMPLETED', stopped_at = GREATEST(started_at, LEAST(paid_until, ${now}))
          WHERE vehicle_id = ${vehicleId} AND status = 'ACTIVE' AND paid_until < ${now}
            AND id IS DISTINCT FROM ${orderedSession}`.execute(trx);

        const extend = async (where: ReturnType<typeof sql>) => {
          const updated = await sql<{ id: string }>`
            UPDATE parking_sessions
            SET paid_until = GREATEST(paid_until, ${now}) + make_interval(mins => ${order.duration_min}),
                fee_uah = COALESCE(fee_uah, 0) + ${amount}
            WHERE ${where} AND status = 'ACTIVE'
            RETURNING id::text AS id`.execute(trx);
          return updated.rows[0] ? Number(updated.rows[0].id) : null;
        };

        let sessionId: number | null = null;
        if (orderedSession !== null) sessionId = await extend(sql`id = ${orderedSession}`);
        if (sessionId === null) {
          const inserted = await sql<{ id: string }>`
            INSERT INTO parking_sessions (user_id, vehicle_id, site_id, started_at, status,
                                          paid_until, fee_uah)
            VALUES (${Number(order.user_id)}, ${vehicleId}, ${Number(order.site_id)}, ${now},
                    'ACTIVE', ${now}::timestamptz + make_interval(mins => ${order.duration_min}),
                    ${amount})
            ON CONFLICT DO NOTHING RETURNING id::text AS id`.execute(trx);
          sessionId = inserted.rows[0] ? Number(inserted.rows[0].id) : null;
        }
        // Another paid session of this car is still running (two orders at once): add the time to it.
        if (sessionId === null) sessionId = await extend(sql`vehicle_id = ${vehicleId}`);

        await sql`
          UPDATE parking_orders SET session_id = ${sessionId}, applied_at = ${now}
          WHERE id = ${orderId}`.execute(trx);
        if (sessionId !== null) {
          // the reminders belonged to the old end time
          await sql`
            DELETE FROM notifications
            WHERE session_id = ${sessionId} AND kind IN ('expiring', 'expired')`.execute(trx);
        }
        return sessionId;
      });
    },

    async unappliedPaid(userId) {
      const result = await sql<{ id: string }>`
        SELECT o.id::text AS id
        FROM parking_orders o
        JOIN payments p ON p.target_type = 'order' AND p.target_id = o.id AND p.status = 'SUCCEEDED'
        WHERE o.user_id = ${userId} AND o.applied_at IS NULL
        ORDER BY o.id`.execute(db);
      return result.rows.map((r) => Number(r.id));
    },
  };
}
