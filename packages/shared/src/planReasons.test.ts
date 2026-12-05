import { describe, expect, it } from "vitest";
import { en } from "./locales/en";
import { uk } from "./locales/uk";
import { reasonText, zoneLabel, type ReasonFormat, type Translate } from "./planReasons";
import type { PlanReason, PlanReasonCode } from "./types";

/** A tiny i18next: finds the key in a translation object and fills {{placeholders}}. */
function translator(texts: object, units: { min: string; uah: string }): [Translate, ReasonFormat] {
  const t: Translate = (key, options = {}) => {
    const found = key
      .split(".")
      .reduce<unknown>((o, part) => (o as Record<string, unknown>)[part], texts);
    expect(typeof found, `missing text ${key}`).toBe("string");
    return (found as string).replace(/{{(\w+)}}/g, (_, name: string) => String(options[name]));
  };
  const f: ReasonFormat = {
    min: (n) => `${n} ${units.min}`,
    duration: (n) => `${n} ${units.min}`,
    uah: (n) => `${n} ${units.uah}`,
  };
  return [t, f];
}

const reasons: PlanReason[] = [
  { code: "walk_single", params: { label: "Ратуша", farthest: 5, total: 9 } },
  { code: "walk_multi", params: { farthest: 5, total: 12 } },
  { code: "one_parking_many", params: { count: 2, maxLeg: 8, limit: 15 } },
  { code: "free_site", params: {} },
  { code: "tariff_off", params: { zone: "II зона", zoneCode: "II" } },
  { code: "pay", params: { fee: 35, minutes: 60, rate: 35, zone: "II зона", zoneCode: "II" } },
  { code: "occupancy_known", params: { percent: 14, search: 1 } },
  { code: "occupancy_unknown", params: { percent: 50, search: 3 } },
  { code: "value", params: { valuePerMin: 0.5, cost: 0.43 } },
  { code: "drive_from_previous", params: { minutes: 4 } },
  { code: "split_no_path", params: { from: "A", to: "B" } },
  { code: "split_over_limit", params: { from: "A", to: "B", leg: 40, limit: 15 } },
  { code: "split_no_common", params: { limit: 15 } },
];

describe("reasonText", () => {
  it("has a text in both languages for every code, with no placeholder left open", () => {
    const all: PlanReasonCode[] = reasons.map((r) => r.code);
    expect(new Set(all).size).toBe(13);
    for (const [texts, units] of [
      [uk, { min: "хв", uah: "грн" }],
      [en, { min: "min", uah: "UAH" }],
    ] as const) {
      const [t, f] = translator(texts, units);
      for (const reason of reasons) {
        const sentence = reasonText(reason, t, f);
        expect(sentence, reason.code).not.toMatch(/{{|undefined|NaN/);
      }
    }
  });

  it("English has no Ukrainian words from the template (only data such as street names)", () => {
    const [t, f] = translator(en, { min: "min", uah: "UAH" });
    const sentences = reasons
      .filter((r) => r.code !== "walk_single")
      .map((r) => reasonText(r, t, f))
      .join(" ");
    expect(sentences).not.toMatch(/[А-Яа-яІіЇїЄє]/);
    expect(reasonText(reasons[0]!, t, f)).toContain("5 min on foot to “Ратуша”");
  });

  it("shows a payment in the UI language", () => {
    const [t, f] = translator(en, { min: "min", uah: "UAH" });
    expect(reasonText(reasons[5]!, t, f)).toBe("Payment 35 UAH for 60 min (35 UAH/h, Zone II).");
    const [tu, fu] = translator(uk, { min: "хв", uah: "грн" });
    expect(reasonText(reasons[5]!, tu, fu)).toBe("Оплата 35 грн за 60 хв (35 грн/год, II зона).");
  });
});

describe("zoneLabel", () => {
  const [t] = translator(en, { min: "min", uah: "UAH" });
  it("builds the name of a roman-numeral zone", () => {
    expect(zoneLabel("IV", "IV зона", t)).toBe("Zone IV");
  });
  it("keeps the name of any other zone and handles a missing one", () => {
    expect(zoneLabel("T", "Туристична", t)).toBe("Туристична");
    expect(zoneLabel(null, null, t)).toBe("");
  });
});
