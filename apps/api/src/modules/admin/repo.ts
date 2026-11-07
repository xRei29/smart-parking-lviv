import type { PaidWindow } from "@smart-parking/domain";
import { type Kysely, sql } from "kysely";
import type { Database } from "../../db/client.js";

export interface TariffRow {
  id: number;
  code: string;
  name: string;
  rateUahPerHour: number;
  billingStepMin: number;
  paidWindows: PaidWindow[];
  maxStayMin: number | null;
  zones: { code: string; name: string }[];
  sites: number;
}

export interface TariffChange {
  rateUahPerHour: number;
  billingStepMin: number;
  paidWindows: PaidWindow[];
  maxStayMin: number | null;
}

export interface HolidayRow {
  /** "YYYY-MM-DD" */
  date: string;
  name: string;
}

export interface Stats {
  generatedAt: string;
  users: { drivers: number; vehicles: number };
  sessions: { active: number; completedLast30Days: number };
  payments: {
    succeeded: number;
    failed: number;
    revenueUah: number;
    revenueLast30DaysUah: number;
  };
  fines: { issued: number; paid: number; unpaid: number };
  planner: { requestsLast24h: number; avgMs: number | null; p95Ms: number | null };
}

export interface AdminRepo {
  listTariffs(): Promise<TariffRow[]>;
  /** Replaces the editable fields of a tariff; null if there is no such tariff. */
  updateTariff(id: number, change: TariffChange): Promise<TariffRow | null>;
  listHolidays(year: number | undefined): Promise<HolidayRow[]>;
  upsertHoliday(holiday: HolidayRow): Promise<void>;
  /** False if the date was not a holiday. */
  deleteHoliday(date: string): Promise<boolean>;
  stats(): Promise<Stats>;
}

interface RawTariff {
  id: number;
  code: string;
  name: string;
  rate: string;
  step: number;
  paid_windows: PaidWindow[];
  max_stay: number | null;
  zones: { code: string; name: string }[] | null;
  sites: string;
}

const toTariff = (r: RawTariff): TariffRow => ({
  id: r.id,
  code: r.code,
  name: r.name,
  rateUahPerHour: Number(r.rate),
  billingStepMin: r.step,
  paidWindows: r.paid_windows,
  maxStayMin: r.max_stay,
  zones: r.zones ?? [],
  sites: Number(r.sites),
});

const num = (value: string | number | null | undefined): number => Number(value ?? 0);

export function createAdminRepo(db: Kysely<Database>): AdminRepo {
  async function loadTariffs(onlyId?: number): Promise<TariffRow[]> {
    const filter = onlyId === undefined ? sql`` : sql`WHERE t.id = ${onlyId}`;
    const result = await sql<RawTariff>`
      SELECT t.id, t.code, t.name, t.rate_uah_per_hour AS rate, t.billing_step_min AS step,
             t.paid_windows, t.max_stay_min AS max_stay,
             (SELECT json_agg(json_build_object('code', z.code, 'name', z.name) ORDER BY z.sort_order)
              FROM tariff_zones z WHERE z.tariff_id = t.id) AS zones,
             (SELECT count(*) FROM parking_sites s
              JOIN tariff_zones z ON z.id = s.tariff_zone_id WHERE z.tariff_id = t.id) AS sites
      FROM tariffs t ${filter} ORDER BY t.id`.execute(db);
    return result.rows.map(toTariff);
  }

  return {
    listTariffs: () => loadTariffs(),

    async updateTariff(id, change) {
      const updated = await sql<{ id: number }>`
        UPDATE tariffs
        SET rate_uah_per_hour = ${change.rateUahPerHour},
            billing_step_min = ${change.billingStepMin},
            paid_windows = ${JSON.stringify(change.paidWindows)}::jsonb,
            max_stay_min = ${change.maxStayMin}
        WHERE id = ${id} RETURNING id`.execute(db);
      if (updated.rows.length === 0) return null;
      return (await loadTariffs(id))[0] ?? null;
    },

    async listHolidays(year) {
      const filter = year === undefined ? sql`` : sql`WHERE extract(year FROM date) = ${year}`;
      const result = await sql<{ d: string; name: string }>`
        SELECT to_char(date, 'YYYY-MM-DD') AS d, name FROM holidays ${filter} ORDER BY date`.execute(
        db,
      );
      return result.rows.map((r) => ({ date: r.d, name: r.name }));
    },

    async upsertHoliday({ date, name }) {
      await sql`
        INSERT INTO holidays (date, name) VALUES (${date}::date, ${name})
        ON CONFLICT (date) DO UPDATE SET name = EXCLUDED.name`.execute(db);
    },

    async deleteHoliday(date) {
      const result = await sql`DELETE FROM holidays WHERE date = ${date}::date RETURNING 1`.execute(
        db,
      );
      return result.rows.length > 0;
    },

    async stats() {
      const one = async <T extends object>(query: ReturnType<typeof sql<T>>): Promise<T> =>
        (await query.execute(db)).rows[0]!;

      const users = await one<{ drivers: string; vehicles: string }>(sql`
        SELECT (SELECT count(*) FROM users WHERE role = 'driver') AS drivers,
               (SELECT count(*) FROM vehicles) AS vehicles`);
      const sessions = await one<{ active: string; completed: string }>(sql`
        SELECT count(*) FILTER (WHERE status = 'ACTIVE') AS active,
               count(*) FILTER (WHERE status = 'COMPLETED'
                                AND stopped_at > now() - interval '30 days') AS completed
        FROM parking_sessions`);
      const payments = await one<{
        ok: string;
        failed: string;
        revenue: string;
        revenue30: string;
      }>(sql`
        SELECT count(*) FILTER (WHERE status = 'SUCCEEDED') AS ok,
               count(*) FILTER (WHERE status = 'FAILED') AS failed,
               coalesce(sum(amount_uah) FILTER (WHERE status = 'SUCCEEDED'), 0) AS revenue,
               coalesce(sum(amount_uah) FILTER (WHERE status = 'SUCCEEDED'
                        AND created_at > now() - interval '30 days'), 0) AS revenue30
        FROM payments`);
      const fines = await one<{ issued: string; paid: string }>(sql`
        SELECT count(*) AS issued, count(*) FILTER (WHERE status = 'PAID') AS paid FROM fines`);
      const planner = await one<{ n: string; avg: string | null; p95: number | null }>(sql`
        SELECT count(*) AS n, avg(computed_ms) AS avg,
               percentile_cont(0.95) WITHIN GROUP (ORDER BY computed_ms) AS p95
        FROM plan_requests WHERE created_at > now() - interval '24 hours'`);

      const issued = num(fines.issued);
      const paid = num(fines.paid);
      return {
        generatedAt: new Date().toISOString(),
        users: { drivers: num(users.drivers), vehicles: num(users.vehicles) },
        sessions: { active: num(sessions.active), completedLast30Days: num(sessions.completed) },
        payments: {
          succeeded: num(payments.ok),
          failed: num(payments.failed),
          revenueUah: num(payments.revenue),
          revenueLast30DaysUah: num(payments.revenue30),
        },
        fines: { issued, paid, unpaid: issued - paid },
        planner: {
          requestsLast24h: num(planner.n),
          avgMs: planner.avg === null ? null : Math.round(Number(planner.avg)),
          p95Ms: planner.p95 === null ? null : Math.round(Number(planner.p95)),
        },
      };
    },
  };
}
