import { describe, expect, it } from "vitest";
import { parseSchedule } from "./schedule.js";

describe("parseSchedule", () => {
  it("parses every day", () => {
    expect(parseSchedule("Щоденно 08:00–20:00")).toEqual({
      days: [1, 2, 3, 4, 5, 6, 7],
      from: "08:00",
      to: "20:00",
    });
  });

  it("parses Monday to Friday", () => {
    expect(parseSchedule("Пн.–пт. 08:00–20:00").days).toEqual([1, 2, 3, 4, 5]);
  });

  it("parses Friday to Sunday", () => {
    expect(parseSchedule("Пт.–нд. 08:00–20:00").days).toEqual([5, 6, 7]);
  });

  it("handles a range that wraps over the week end", () => {
    expect(parseSchedule("Сб.–пн. 09:00–18:00").days).toEqual([6, 7, 1]);
  });

  it("accepts a plain hyphen and a single-digit hour", () => {
    expect(parseSchedule("Пн-пт 8:00-20:00")).toEqual({
      days: [1, 2, 3, 4, 5],
      from: "08:00",
      to: "20:00",
    });
  });

  it("rejects unknown text", () => {
    expect(() => parseSchedule("за домовленістю")).toThrow(/Cannot parse/);
    expect(() => parseSchedule("Аа.–бб. 08:00–20:00")).toThrow(/Unknown weekday/);
  });
});
