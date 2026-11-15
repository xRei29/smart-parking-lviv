import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export type NotificationKind = "stay_limit" | "long_stay" | "autopay_paid" | "expiring" | "expired";

export interface NotificationRow {
  id: number;
  kind: NotificationKind;
  sessionId: number | null;
  data: Record<string, unknown>;
  createdAt: Date;
  readAt: Date | null;
}

export interface NotificationsRepo {
  /**
   * Creates the reminders that are due for the driver's active sessions: `expiring` shortly
   * before the paid time ends, `expired` after it has ended. Each is made once per end time
   * (paying for more time removes the old ones, so the next end gets its own).
   */
  createDue(userId: number, now: Date, rules: { warnMin: number }): Promise<void>;
  add(
    userId: number,
    notification: { kind: NotificationKind; sessionId: number | null; data: object },
  ): Promise<void>;
  list(userId: number, limit: number): Promise<NotificationRow[]>;
  markAllRead(userId: number, now: Date): Promise<void>;
}

interface RawNotification {
  id: string;
  kind: NotificationKind;
  session_id: string | null;
  data: Record<string, unknown>;
  created_at: Date;
  read_at: Date | null;
}

const toRow = (r: RawNotification): NotificationRow => ({
  id: Number(r.id),
  kind: r.kind,
  sessionId: r.session_id === null ? null : Number(r.session_id),
  data: r.data,
  createdAt: r.created_at,
  readAt: r.read_at,
});

export function createNotificationsRepo(db: Kysely<Database>): NotificationsRepo {
  return {
    async createDue(userId, now, { warnMin }) {
      await sql`
        INSERT INTO notifications (user_id, kind, session_id, data, created_at)
        SELECT ps.user_id, 'expiring', ps.id,
               jsonb_build_object(
                 'siteName', s.name,
                 'paidUntil', ps.paid_until,
                 'leftMin', ceil(extract(epoch FROM (ps.paid_until - ${now}::timestamptz)) / 60)),
               ${now}
        FROM parking_sessions ps JOIN parking_sites s ON s.id = ps.site_id
        WHERE ps.user_id = ${userId} AND ps.status = 'ACTIVE'
          AND ps.paid_until > ${now}
          AND ps.paid_until - make_interval(mins => ${warnMin}) <= ${now}
        ON CONFLICT ON CONSTRAINT notifications_once_per_session_uq DO NOTHING`.execute(db);
      await sql`
        INSERT INTO notifications (user_id, kind, session_id, data, created_at)
        SELECT ps.user_id, 'expired', ps.id,
               jsonb_build_object('siteName', s.name, 'paidUntil', ps.paid_until),
               ${now}
        FROM parking_sessions ps JOIN parking_sites s ON s.id = ps.site_id
        WHERE ps.user_id = ${userId} AND ps.status = 'ACTIVE' AND ps.paid_until <= ${now}
        ON CONFLICT ON CONSTRAINT notifications_once_per_session_uq DO NOTHING`.execute(db);
    },

    async add(userId, { kind, sessionId, data }) {
      await sql`
        INSERT INTO notifications (user_id, kind, session_id, data)
        VALUES (${userId}, ${kind}, ${sessionId}, ${JSON.stringify(data)}::jsonb)
        ON CONFLICT ON CONSTRAINT notifications_once_per_session_uq DO NOTHING`.execute(db);
    },

    async list(userId, limit) {
      const result = await sql<RawNotification>`
        SELECT id::text AS id, kind, session_id::text AS session_id, data, created_at, read_at
        FROM notifications WHERE user_id = ${userId}
        ORDER BY created_at DESC, id DESC LIMIT ${limit}`.execute(db);
      return result.rows.map(toRow);
    },

    async markAllRead(userId, now) {
      await sql`
        UPDATE notifications SET read_at = ${now}
        WHERE user_id = ${userId} AND read_at IS NULL`.execute(db);
    },
  };
}
