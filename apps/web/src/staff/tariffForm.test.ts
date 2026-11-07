import { describe, expect, it } from "vitest";
import type { Tariff } from "./staffApi";
import {
  parseForm,
  toForm,
  toggleDay,
  windowsOverlap,
  type TariffForm,
  type WindowForm,
} from "./tariffForm";

const tariff: Tariff = {
  id: 1,
  code: "I",
  name: "Тариф I",
  rateUahPerHour: 45,
  billingStepMin: 15,
  paidWindows: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "08:00", to: "20:00" }],
  maxStayMin: null,
  zones: [{ code: "I", name: "I зона" }],
  sites: 4,
};

const win = (days: number[], from: string, to: string): WindowForm => ({ id: 1, days, from, to });
const form = (over: Partial<TariffForm> = {}): TariffForm => ({ ...toForm(tariff), ...over });

describe("toForm / parseForm", () => {
  it("round-trips a tariff", () => {
    expect(parseForm(toForm(tariff))).toEqual({
      ok: true,
      change: {
        rateUahPerHour: 45,
        billingStepMin: 15,
        maxStayMin: null,
        paidWindows: tariff.paidWindows,
      },
    });
  });

  it("accepts a decimal comma, rounds to kopecks, reads the max stay", () => {
    const result = parseForm(form({ rate: "12,345", maxStay: "180" }));
    expect(result).toMatchObject({ ok: true, change: { rateUahPerHour: 12.35, maxStayMin: 180 } });
  });

  it("reports wrong numbers", () => {
    for (const rate of ["", "abc", "-1", "1001"]) {
      expect(parseForm(form({ rate }))).toEqual({ ok: false, errors: ["rate"] });
    }
    for (const step of ["", "0", "1.5", "121"]) {
      expect(parseForm(form({ step }))).toEqual({ ok: false, errors: ["step"] });
    }
    for (const maxStay of ["0", "x", "1441", "2.5"]) {
      expect(parseForm(form({ maxStay }))).toEqual({ ok: false, errors: ["maxStay"] });
    }
  });

  it("reports wrong windows: no days, bad time, end before start, too many", () => {
    const bad = (w: WindowForm[]) => parseForm(form({ windows: w }));
    expect(bad([win([], "08:00", "20:00")])).toEqual({ ok: false, errors: ["windows"] });
    expect(bad([win([1], "8:00", "20:00")])).toEqual({ ok: false, errors: ["windows"] });
    expect(bad([win([1], "20:00", "08:00")])).toEqual({ ok: false, errors: ["windows"] });
    expect(bad(Array.from({ length: 15 }, () => win([1], "08:00", "09:00")))).toEqual({
      ok: false,
      errors: ["windows"],
    });
  });

  it("reports overlapping windows, and allows touching ones", () => {
    expect(
      parseForm(form({ windows: [win([1, 2], "08:00", "14:00"), win([2], "13:00", "20:00")] })),
    ).toEqual({ ok: false, errors: ["overlap"] });
    expect(
      parseForm(form({ windows: [win([1], "08:00", "14:00"), win([1], "14:00", "20:00")] })).ok,
    ).toBe(true);
  });

  it("accepts a tariff without windows (never paid)", () => {
    expect(parseForm(form({ windows: [] }))).toMatchObject({
      ok: true,
      change: { paidWindows: [] },
    });
  });

  it("collects several errors at once", () => {
    expect(parseForm(form({ rate: "x", step: "0" }))).toEqual({
      ok: false,
      errors: ["rate", "step"],
    });
  });
});

describe("windows helpers", () => {
  it("windowsOverlap looks at each weekday separately", () => {
    expect(
      windowsOverlap([
        { days: [1], from: "08:00", to: "14:00" },
        { days: [2], from: "09:00", to: "10:00" },
      ]),
    ).toBe(false);
    expect(
      windowsOverlap([
        { days: [1], from: "08:00", to: "14:00" },
        { days: [1], from: "09:00", to: "10:00" },
      ]),
    ).toBe(true);
  });

  it("toggleDay adds and removes a weekday and keeps the order", () => {
    const w = win([1, 3], "08:00", "20:00");
    expect(toggleDay(w, 2).days).toEqual([1, 2, 3]);
    expect(toggleDay(w, 3).days).toEqual([1]);
  });

  it("toForm copies the days, so editing the form does not change the tariff", () => {
    const f = toForm(tariff);
    f.windows[0]!.days.pop();
    expect(tariff.paidWindows[0]!.days).toHaveLength(7);
  });
});
