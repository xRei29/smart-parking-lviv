import { describe, expect, it } from "vitest";
import {
  addStop,
  planErrorKey,
  pointStop,
  replaceStopPlace,
  roundUpToStep,
  type PlannerStop,
} from "./planner";
import { ApiRequestError } from "./types";

describe("planner stops", () => {
  it("rounds a point dropped on the map and keeps the given label", () => {
    expect(pointStop(49.84191234, 24.03151234, "Точка")).toEqual({
      lat: 49.841912,
      lng: 24.031512,
      label: "Точка",
    });
  });

  it("moves a stop to a new place without changing its order or time", () => {
    let stops: PlannerStop[] = [];
    stops = addStop(stops, { label: "A", lat: 1, lng: 1 }, 1);
    stops = addStop(stops, { label: "B", lat: 2, lng: 2 }, 2);
    const moved = replaceStopPlace(stops, 1, { label: "C", lat: 3, lng: 3 });
    expect(moved.map((s) => s.label)).toEqual(["C", "B"]);
    expect(moved[0]!.dwellMin).toBe(stops[0]!.dwellMin);
  });
});

describe("roundUpToStep", () => {
  it("rounds up to the next step and keeps an exact step", () => {
    expect(roundUpToStep(new Date("2026-12-04T10:02:00Z"), 5).toISOString()).toBe(
      "2026-12-04T10:05:00.000Z",
    );
    expect(roundUpToStep(new Date("2026-12-04T10:15:00Z"), 15).toISOString()).toBe(
      "2026-12-04T10:15:00.000Z",
    );
  });
});

describe("planErrorKey", () => {
  it("names the network, the rate limit, the service area and anything else", () => {
    expect(planErrorKey(new ApiRequestError(0, "network", ""))).toBe("plan.error.network");
    expect(planErrorKey(new ApiRequestError(429, "rate_limited", ""))).toBe("plan.error.rateLimit");
    expect(planErrorKey(new ApiRequestError(422, "outside_service_area", ""))).toBe(
      "plan.error.outside",
    );
    expect(planErrorKey(new Error("x"))).toBe("plan.error.generic");
  });
});
