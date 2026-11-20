import { describe, expect, it } from "vitest";
import { formatClock, formatDateTime, formatTime, pickTimeZone } from "./format";

describe("pickTimeZone", () => {
  const knows = (zones: string[]) => (name: string) => {
    if (!zones.includes(name)) throw new RangeError(`Invalid time zone: ${name}`);
  };

  it("prefers the current name of the Kyiv zone", () => {
    expect(pickTimeZone(undefined, knows(["Europe/Kyiv", "Europe/Kiev"]))).toBe("Europe/Kyiv");
  });

  it("falls back to the old name on older phones instead of throwing", () => {
    expect(pickTimeZone(undefined, knows(["Europe/Kiev"]))).toBe("Europe/Kiev");
  });

  it("uses the device zone when no name is known", () => {
    expect(pickTimeZone(undefined, knows([]))).toBeUndefined();
  });

  it("finds a zone on this machine", () => {
    expect(pickTimeZone()).toMatch(/^Europe\/Kyi?e?v$/);
  });
});

describe("formatClock", () => {
  it("formats hours, minutes and seconds", () => {
    expect(formatClock(0)).toBe("00:00:00");
    expect(formatClock(3_725_000)).toBe("01:02:05");
    expect(formatClock(100 * 3_600_000)).toBe("100:00:00");
  });

  it("never shows negative time (clock skew)", () => {
    expect(formatClock(-5000)).toBe("00:00:00");
  });
});

describe("formatDateTime", () => {
  it("shows Lviv time in summer (UTC+3) and in winter (UTC+2)", () => {
    expect(formatDateTime("2026-06-10T14:50:00Z")).toBe("10.06.2026 17:50");
    expect(formatDateTime("2026-12-10T14:50:00Z")).toBe("10.12.2026 16:50");
    expect(formatTime("2026-06-10T14:50:00Z")).toBe("17:50");
  });

  it("shows midnight as 00:xx, not 24:xx", () => {
    expect(formatTime("2026-06-10T21:05:00Z")).toBe("00:05");
  });
});
