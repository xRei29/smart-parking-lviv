import { describe, expect, it } from "vitest";
import "../i18n";
import {
  addStop,
  arrivalToIso,
  defaultArrivalValue,
  moveStop,
  relocateStop,
  removeStop,
  stepDwell,
  stepDwellValue,
  toRequestStops,
  type PlannerStop,
} from "./stops";

const place = (label: string) => ({ label, lat: 49.84, lng: 24.03 });

function stopsOf(n: number): PlannerStop[] {
  let stops: PlannerStop[] = [];
  for (let i = 1; i <= n; i++) stops = addStop(stops, place(`S${i}`), i);
  return stops;
}

describe("stops list", () => {
  it("adds stops with the default dwell time and stops at five", () => {
    const stops = stopsOf(5);
    expect(stops).toHaveLength(5);
    expect(stops[0]!.dwellMin).toBe(60);
    expect(addStop(stops, place("extra"), 6)).toBe(stops);
  });

  it("removes a stop by id and keeps the order of the rest", () => {
    expect(removeStop(stopsOf(3), 2).map((s) => s.label)).toEqual(["S1", "S3"]);
  });

  it("moves a stop up and down, but not out of the list", () => {
    const stops = stopsOf(3);
    expect(moveStop(stops, 3, -1).map((s) => s.label)).toEqual(["S1", "S3", "S2"]);
    expect(moveStop(stops, 1, 1).map((s) => s.label)).toEqual(["S2", "S1", "S3"]);
    expect(moveStop(stops, 1, -1)).toBe(stops);
    expect(moveStop(stops, 3, 1)).toBe(stops);
  });

  it("relocates a dragged stop and relabels it with the coordinates", () => {
    const moved = relocateStop(stopsOf(2), 2, 49.85, 24.04);
    expect(moved[1]).toMatchObject({ id: 2, lat: 49.85, lng: 24.04 });
    expect(moved[1]!.label).toContain("49.85000");
    expect(moved[0]!.label).toBe("S1");
  });

  it("builds the request stops without internal ids", () => {
    expect(toRequestStops(stopsOf(1))).toEqual([
      { label: "S1", lat: 49.84, lng: 24.03, dwellMin: 60 },
    ]);
  });
});

describe("dwell time", () => {
  it("steps on a 15-minute grid within 5..720", () => {
    expect(stepDwellValue(60, 1)).toBe(75);
    expect(stepDwellValue(60, -1)).toBe(45);
    expect(stepDwellValue(5, 1)).toBe(15);
    expect(stepDwellValue(15, -1)).toBe(5);
    expect(stepDwellValue(5, -1)).toBe(5);
    expect(stepDwellValue(720, 1)).toBe(720);
    expect(stepDwellValue(50, -1)).toBe(45);
  });

  it("changes only the chosen stop", () => {
    const stops = stepDwell(stopsOf(2), 2, 1);
    expect(stops.map((s) => s.dwellMin)).toEqual([60, 75]);
  });
});

describe("arrival time", () => {
  it("rounds the current time up to 5 minutes for the input", () => {
    expect(defaultArrivalValue(new Date(2026, 10, 9, 10, 1, 0))).toBe("2026-11-09T10:05");
    expect(defaultArrivalValue(new Date(2026, 10, 9, 10, 5, 0))).toBe("2026-11-09T10:05");
  });

  it("converts the input value to an ISO string, or null when invalid", () => {
    expect(arrivalToIso("2026-11-09T10:05")).toMatch(/^2026-11-09T\d\d:05:00\.000Z$/);
    expect(arrivalToIso("")).toBeNull();
  });
});
