import type { AnalyticsRepo, DayRevenueRow, HotspotRow, ZoneRevenueRow } from "./repo.js";

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

export interface Analytics {
  days: Period;
  /** One entry for every day of the period (zeros where nothing was paid). */
  revenueByDay: DayRevenueRow[];
  revenueByZone: ZoneRevenueRow[];
  /** Sites with the most fines in the period, worst first. */
  hotspots: HotspotRow[];
  totals: { sessionsUah: number; finesUah: number; fines: number };
}

export interface AnalyticsService {
  get(days: Period): Promise<Analytics>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const HOTSPOT_LIMIT = 30;

/** "2026-11-15" for a moment, in Kyiv time (the day the money was paid in). */
export function kyivDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** The last `days` days up to and including `now`, oldest first. */
export function lastDays(now: Date, days: number): string[] {
  const result: string[] = [];
  for (let i = days - 1; i >= 0; i--) result.push(kyivDay(new Date(now.getTime() - i * DAY_MS)));
  return result;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function createAnalyticsService(deps: {
  repo: AnalyticsRepo;
  now?: () => Date;
}): AnalyticsService {
  const now = deps.now ?? (() => new Date());
  return {
    async get(days) {
      const at = now();
      // the period starts at the beginning of its first day, so that day is counted in full
      const dates = lastDays(at, days);
      const since = new Date(at.getTime() - days * DAY_MS);
      const [byDay, byZone, hotspots] = await Promise.all([
        deps.repo.revenueByDay(since),
        deps.repo.revenueByZone(since),
        deps.repo.hotspots(since, HOTSPOT_LIMIT),
      ]);
      const known = new Map(byDay.map((row) => [row.date, row]));
      const revenueByDay = dates.map(
        (date) => known.get(date) ?? { date, sessionsUah: 0, finesUah: 0 },
      );
      return {
        days,
        revenueByDay,
        revenueByZone: byZone,
        hotspots,
        totals: {
          sessionsUah: round2(revenueByDay.reduce((sum, d) => sum + d.sessionsUah, 0)),
          finesUah: round2(revenueByDay.reduce((sum, d) => sum + d.finesUah, 0)),
          fines: hotspots.reduce((sum, h) => sum + h.fines, 0),
        },
      };
    },
  };
}
