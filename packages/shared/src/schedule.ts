// The paid-hours schedule of a city site. The city data has it as Ukrainian text ("Пн.–пт.
// 08:00–20:00"); here it is read into days and hours, so both languages can show it and the app can
// tell when paying starts again.
import { formatTime } from "./format";

/** Days of the week as 0 = Monday … 6 = Sunday. */
export const WEEK_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type WeekDay = (typeof WEEK_DAYS)[number];

export interface Schedule {
  /** "daily", or the first and the last paid day (0 = Monday … 6 = Sunday). */
  days: "daily" | { from: number; to: number };
  /** Paid hours as "HH:MM" each. */
  start: string;
  end: string;
}

const UK_DAYS: Record<string, number> = { пн: 0, вт: 1, ср: 2, чт: 3, пт: 4, сб: 5, нд: 6 };
const HOURS = /(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})\s*$/;
const RANGE = /^(пн|вт|ср|чт|пт|сб|нд)\.?\s*[–-]\s*(пн|вт|ср|чт|пт|сб|нд)\.?\s+/i;

const pad = (n: string) => n.padStart(2, "0");

/**
 * Reads "Щоденно 08:00–20:00" or "Пн.–пт. 08:00–20:00". Text of any other form gives null, so the
 * caller can show it as it is and nothing from the city data is lost.
 */
export function parseSchedule(text: string | null | undefined): Schedule | null {
  if (!text) return null;
  const clean = text.trim();
  const hours = HOURS.exec(clean);
  if (!hours) return null;
  const start = `${pad(hours[1]!)}:${hours[2]}`;
  const end = `${pad(hours[3]!)}:${hours[4]}`;
  if (/^щоденно\s+/i.test(clean)) return { days: "daily", start, end };
  const range = RANGE.exec(clean);
  if (!range) return null;
  const from = UK_DAYS[range[1]!.toLowerCase()];
  const to = UK_DAYS[range[2]!.toLowerCase()];
  if (from === undefined || to === undefined) return null;
  return { days: { from, to }, start, end };
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** "пн–пт 08:00–20:00" / "Mon–Fri 08:00–20:00"; unknown text is returned unchanged. */
export function scheduleText(text: string, t: Translate): string {
  const schedule = parseSchedule(text);
  if (!schedule) return text;
  const hours = `${schedule.start}–${schedule.end}`;
  if (schedule.days === "daily") return t("schedule.daily", { hours });
  return t("schedule.range", {
    from: t(`schedule.day.${WEEK_DAYS[schedule.days.from]}`),
    to: t(`schedule.day.${WEEK_DAYS[schedule.days.to]}`),
    hours,
  });
}

/** Monday-based day of the week of a local date: 0 = Monday … 6 = Sunday. */
function weekDay(date: Date): number {
  return (date.getDay() + 6) % 7;
}

function paysOn(schedule: Schedule, day: number): boolean {
  if (schedule.days === "daily") return true;
  const { from, to } = schedule.days;
  return from <= to ? day >= from && day <= to : day >= from || day <= to;
}

/**
 * When paying starts next after `now` (local time), or null if the schedule is unknown. Used to say
 * "free now until 08:00" at night. Public holidays are not known here; the server's price is still
 * the one that counts.
 */
export function nextPaidStart(schedule: Schedule, now: Date): Date | null {
  const [hour, minute] = schedule.start.split(":").map(Number) as [number, number];
  for (let add = 0; add <= 7; add += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add, hour, minute);
    if (day.getTime() > now.getTime() && paysOn(schedule, weekDay(day))) return day;
  }
  return null;
}

/** "08:00" if paying starts later today, "пн 08:00" / "Mon 08:00" on another day. */
export function paidStartText(at: Date, now: Date, t: Translate): string {
  const time = formatTime(at.toISOString());
  if (at.toDateString() === now.toDateString()) return time;
  return `${t(`schedule.day.${WEEK_DAYS[weekDay(at)]}`)} ${time}`;
}
