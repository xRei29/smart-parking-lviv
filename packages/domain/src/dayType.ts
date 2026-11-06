import type { DayType } from "./occupancy.js";
import type { PaidWindow } from "./schedule.js";

/** Local time in Lviv (Europe/Kyiv) split into the parts business rules need. */
export interface KyivTime {
  /** "YYYY-MM-DD" */
  date: string;
  /** 0..23 */
  hour: number;
  minute: number;
  /** ISO weekday: 1 = Monday ... 7 = Sunday */
  isoWeekday: number;
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  weekday: "short",
  hourCycle: "h23",
});

/** Converts an instant to Lviv local time (handles daylight saving time). */
export function kyivTime(at: Date): KyivTime {
  const parts = Object.fromEntries(formatter.formatToParts(at).map((p) => [p.type, p.value]));
  return {
    date: `${parts["year"]}-${parts["month"]}-${parts["day"]}`,
    hour: Number(parts["hour"]),
    minute: Number(parts["minute"]),
    isoWeekday: WEEKDAYS[parts["weekday"] ?? ""] ?? 1,
  };
}

/** Sunday and public holidays share one occupancy profile; Saturday has its own. */
export function dayTypeFor(time: KyivTime, holidays: ReadonlySet<string>): DayType {
  if (holidays.has(time.date) || time.isoWeekday === 7) return "sunday_holiday";
  if (time.isoWeekday === 6) return "saturday";
  return "weekday";
}

const toMinutes = (clock: string): number => {
  const [h, m] = clock.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** True if parking is paid at this local time: inside a paid window and not a public holiday. */
export function isPaidAt(
  windows: readonly PaidWindow[],
  time: KyivTime,
  holidays: ReadonlySet<string>,
): boolean {
  if (holidays.has(time.date)) return false;
  const minutes = time.hour * 60 + time.minute;
  return windows.some(
    (w) =>
      w.days.includes(time.isoWeekday) && minutes >= toMinutes(w.from) && minutes < toMinutes(w.to),
  );
}
