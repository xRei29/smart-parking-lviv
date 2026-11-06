import { describe, expect, it } from "vitest";
import { dayTypeFor, isPaidAt, kyivTime } from "./dayType.js";
import { parseSchedule } from "./schedule.js";

describe("kyivTime", () => {
  it("uses winter time (UTC+2) in November", () => {
    expect(kyivTime(new Date("2026-11-09T08:30:00Z"))).toEqual({
      date: "2026-11-09",
      hour: 10,
      minute: 30,
      isoWeekday: 1,
    });
  });

  it("uses summer time (UTC+3) in July and rolls the date over midnight", () => {
    const t = kyivTime(new Date("2026-07-10T21:30:00Z"));
    expect(t).toMatchObject({ date: "2026-07-11", hour: 0, minute: 30, isoWeekday: 6 });
  });

  it("handles the spring DST jump (29.03.2026 03:00 -> 04:00)", () => {
    expect(kyivTime(new Date("2026-03-29T00:30:00Z")).hour).toBe(2);
    expect(kyivTime(new Date("2026-03-29T01:30:00Z")).hour).toBe(4);
  });
});

describe("dayTypeFor", () => {
  const holidays = new Set(["2026-08-24"]);

  it("maps weekdays, Saturday, Sunday and holidays", () => {
    expect(dayTypeFor(kyivTime(new Date("2026-11-09T10:00:00Z")), holidays)).toBe("weekday");
    expect(dayTypeFor(kyivTime(new Date("2026-11-14T10:00:00Z")), holidays)).toBe("saturday");
    expect(dayTypeFor(kyivTime(new Date("2026-11-15T10:00:00Z")), holidays)).toBe("sunday_holiday");
    expect(dayTypeFor(kyivTime(new Date("2026-08-24T10:00:00Z")), holidays)).toBe("sunday_holiday");
  });
});

describe("isPaidAt", () => {
  const daily = [parseSchedule("Щоденно 08:00–20:00")];
  const weekdays = [parseSchedule("Пн.–пт. 08:00–20:00")];
  const at = (iso: string) => kyivTime(new Date(iso));
  const none = new Set<string>();

  it("is paid inside the window and free outside it", () => {
    expect(isPaidAt(daily, at("2026-11-09T08:00:00Z"), none)).toBe(true); // 10:00 local
    expect(isPaidAt(daily, at("2026-11-09T05:59:00Z"), none)).toBe(false); // 07:59 local
    expect(isPaidAt(daily, at("2026-11-09T06:00:00Z"), none)).toBe(true); // 08:00 local
    expect(isPaidAt(daily, at("2026-11-09T18:00:00Z"), none)).toBe(false); // 20:00 local
  });

  it("is free on weekends for Mon-Fri windows", () => {
    expect(isPaidAt(weekdays, at("2026-11-14T10:00:00Z"), none)).toBe(false);
    expect(isPaidAt(weekdays, at("2026-11-13T10:00:00Z"), none)).toBe(true);
  });

  it("is free on public holidays", () => {
    expect(isPaidAt(daily, at("2026-08-24T10:00:00Z"), new Set(["2026-08-24"]))).toBe(false);
  });
});
