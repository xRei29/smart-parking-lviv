// Tariff engine: how much a parking session costs.
// A pure function: no database, no network. Business time is Europe/Kyiv (PLAN.md §6).
import { DateTime } from "luxon";
import type { PaidWindow } from "./schedule.js";

const ZONE = "Europe/Kyiv";
const MS_PER_MINUTE = 60_000;

/** The part of a zone's tariff that the engine needs. */
export interface Tariff {
  rateUahPerHour: number;
  /** The paid time of the whole session is rounded UP to a multiple of this many minutes. */
  billingStepMin: number;
  /** Paid windows by weekday, local Europe/Kyiv time (e.g. 08:00-20:00 every day). */
  paidWindows: readonly PaidWindow[];
}

/** A stretch of the session that is either paid or free (used to show the breakdown in the UI). */
export interface FeeInterval {
  from: Date;
  to: Date;
  paid: boolean;
}

export interface FeeResult {
  /** Minutes inside paid windows before rounding up to the billing step. */
  paidMinutes: number;
  /** Minutes that are charged: `paidMinutes` rounded up to the billing step. */
  billedMinutes: number;
  /** Price in hryvnias, rounded to kopecks. */
  feeUah: number;
  /** The whole session split into paid and free stretches, in time order. */
  intervals: FeeInterval[];
}

interface Span {
  from: number; // epoch ms
  to: number;
}

/** "08:00" -> the instant on the given local day; "24:00" means the start of the next day. */
function atClock(day: DateTime, clock: string): number {
  const [h = 0, m = 0] = clock.split(":").map(Number);
  if (h === 24 && m === 0) return day.plus({ days: 1 }).startOf("day").toMillis();
  return day.set({ hour: h, minute: m, second: 0, millisecond: 0 }).toMillis();
}

function validate(tariff: Tariff): void {
  if (!(tariff.rateUahPerHour >= 0)) throw new RangeError("rateUahPerHour must be >= 0");
  if (!(tariff.billingStepMin > 0)) throw new RangeError("billingStepMin must be > 0");
  for (const w of tariff.paidWindows) {
    if (
      atClock(DateTime.fromMillis(0, { zone: ZONE }), w.from) >=
      atClock(DateTime.fromMillis(0, { zone: ZONE }), w.to)
    ) {
      throw new RangeError(
        `Paid window ${w.from}-${w.to} must end after it starts (no midnight crossing)`,
      );
    }
  }
}

/** Paid stretches of [start, end): for every local day, skip holidays, else cut by the weekday's windows. */
function paidSpans(
  tariff: Tariff,
  start: number,
  end: number,
  holidays: ReadonlySet<string>,
): Span[] {
  const spans: Span[] = [];
  let day = DateTime.fromMillis(start, { zone: ZONE }).startOf("day");
  const lastDay = DateTime.fromMillis(end - 1, { zone: ZONE }).startOf("day");

  while (day <= lastDay) {
    if (!holidays.has(day.toISODate()!)) {
      for (const w of tariff.paidWindows) {
        if (!w.days.includes(day.weekday)) continue;
        const from = Math.max(atClock(day, w.from), start);
        const to = Math.min(atClock(day, w.to), end);
        if (to > from) spans.push({ from, to });
      }
    }
    day = day.plus({ days: 1 }).startOf("day");
  }

  // Merge overlapping or touching windows so no minute is counted twice.
  spans.sort((a, b) => a.from - b.from);
  const merged: Span[] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else merged.push({ ...s });
  }
  return merged;
}

/**
 * Cost of parking from `start` (inclusive) to `end` (exclusive).
 *
 * 1. The session is looked at in Europe/Kyiv time, day by day (so daylight saving time is right).
 * 2. Holidays are free; other days are cut by the tariff's paid windows for that weekday.
 * 3. Paid minutes are added up over the whole session, then rounded UP once to the billing step.
 * 4. Price = billed minutes x rate / 60, rounded to kopecks.
 *
 * `holidays` are local dates as "YYYY-MM-DD".
 */
export function computeFee(
  tariff: Tariff,
  start: Date,
  end: Date,
  holidays: ReadonlySet<string> = new Set(),
): FeeResult {
  validate(tariff);
  const from = start.getTime();
  const to = end.getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) throw new RangeError("Invalid date");
  if (to <= from) return { paidMinutes: 0, billedMinutes: 0, feeUah: 0, intervals: [] };

  const spans = paidSpans(tariff, from, to, holidays);
  const paidMs = spans.reduce((total, s) => total + (s.to - s.from), 0);
  const paidMinutes = paidMs / MS_PER_MINUTE;
  const billedMinutes = Math.ceil(paidMinutes / tariff.billingStepMin) * tariff.billingStepMin;
  const feeUah = Math.round(((billedMinutes * tariff.rateUahPerHour) / 60) * 100) / 100;

  // Breakdown: paid spans with the free gaps between them.
  const intervals: FeeInterval[] = [];
  let cursor = from;
  for (const s of spans) {
    if (s.from > cursor)
      intervals.push({ from: new Date(cursor), to: new Date(s.from), paid: false });
    intervals.push({ from: new Date(s.from), to: new Date(s.to), paid: true });
    cursor = s.to;
  }
  if (cursor < to) intervals.push({ from: new Date(cursor), to: new Date(to), paid: false });

  return { paidMinutes, billedMinutes, feeUah, intervals };
}
