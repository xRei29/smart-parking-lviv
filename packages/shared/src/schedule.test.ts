import { describe, expect, it } from "vitest";
import { nextPaidStart, parseSchedule, scheduleText } from "./schedule";

// A tiny stand-in for i18next: returns the key with its values, so the test sees what was asked.
const t = (key: string, options?: Record<string, unknown>) =>
  options ? `${key}(${Object.values(options).join(",")})` : key;

describe("parseSchedule", () => {
  it("reads the three forms found in the city data", () => {
    expect(parseSchedule("Щоденно 08:00–20:00")).toEqual({
      days: "daily",
      start: "08:00",
      end: "20:00",
    });
    expect(parseSchedule("Пн.–пт. 08:00–20:00")).toEqual({
      days: { from: 0, to: 4 },
      start: "08:00",
      end: "20:00",
    });
    expect(parseSchedule("Пт.–нд. 08:00–20:00")?.days).toEqual({ from: 4, to: 6 });
  });
  it("accepts a plain hyphen and one-digit hours", () => {
    expect(parseSchedule("пн-сб 8:00-18:30")).toEqual({
      days: { from: 0, to: 5 },
      start: "08:00",
      end: "18:30",
    });
  });
  it("gives null for empty or unknown text", () => {
    expect(parseSchedule(null)).toBeNull();
    expect(parseSchedule("")).toBeNull();
    expect(parseSchedule("За домовленістю")).toBeNull();
  });
});

describe("scheduleText", () => {
  it("translates days and keeps the hours", () => {
    expect(scheduleText("Щоденно 08:00–20:00", t)).toBe("schedule.daily(08:00–20:00)");
    expect(scheduleText("Пн.–пт. 08:00–20:00", t)).toBe(
      "schedule.range(schedule.day.mon,schedule.day.fri,08:00–20:00)",
    );
  });
  it("shows unknown text as it is", () => {
    expect(scheduleText("За домовленістю", t)).toBe("За домовленістю");
  });
});

describe("nextPaidStart", () => {
  const weekdays = parseSchedule("Пн.–пт. 08:00–20:00")!;
  const daily = parseSchedule("Щоденно 08:00–20:00")!;

  it("is this morning before 08:00", () => {
    // Tuesday 2026-12-01, 03:00 local time.
    expect(nextPaidStart(daily, new Date(2026, 11, 1, 3, 0))).toEqual(new Date(2026, 11, 1, 8, 0));
  });
  it("is tomorrow morning in the evening", () => {
    expect(nextPaidStart(daily, new Date(2026, 11, 1, 21, 0))).toEqual(new Date(2026, 11, 2, 8, 0));
  });
  it("skips the weekend for a Monday–Friday schedule", () => {
    // Saturday 2026-12-05 → Monday 2026-12-07.
    expect(nextPaidStart(weekdays, new Date(2026, 11, 5, 10, 0))).toEqual(
      new Date(2026, 11, 7, 8, 0),
    );
  });
});
