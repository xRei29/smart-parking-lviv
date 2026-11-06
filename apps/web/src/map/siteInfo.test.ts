import { describe, expect, it } from "vitest";
import "../i18n";
import {
  capacityNote,
  disabledSourceNote,
  formatPercent,
  occupancyLevel,
  paidNowText,
  priceText,
  siteTitle,
} from "./siteInfo";

describe("formatPercent", () => {
  it("rounds to whole percent and clamps to 0..100", () => {
    expect(formatPercent(0.724)).toBe("72%");
    expect(formatPercent(0.005)).toBe("1%");
    expect(formatPercent(1.4)).toBe("100%");
    expect(formatPercent(-0.2)).toBe("0%");
  });

  it("returns null when there is no data", () => {
    expect(formatPercent(null)).toBeNull();
    expect(formatPercent(Number.NaN)).toBeNull();
  });
});

describe("occupancyLevel", () => {
  it("describes the load in words", () => {
    expect(occupancyLevel(0.2)).toContain("вільних");
    expect(occupancyLevel(0.6)).toContain("небагато");
    expect(occupancyLevel(0.9)).toContain("майже немає");
    expect(occupancyLevel(null)).toBeNull();
  });
});

describe("notes about where numbers come from", () => {
  it("marks modelled disabled places as an estimate", () => {
    expect(disabledSourceNote("modelled")).toContain("модельна");
    expect(disabledSourceNote("official")).toContain("міста");
    expect(disabledSourceNote("osm")).toContain("OpenStreetMap");
  });

  it("distinguishes official, tagged and estimated capacity", () => {
    expect(capacityNote("official")).toContain("міста");
    expect(capacityNote("tagged")).toContain("OpenStreetMap");
    expect(capacityNote("estimated")).toContain("оцінка");
  });
});

describe("price and paid time", () => {
  it("shows the rate or 'free'", () => {
    expect(priceText(45)).toBe("45 грн/год");
    expect(priceText(null)).toBe("Безкоштовно");
  });

  it("says nothing about paid time for free parking", () => {
    expect(paidNowText({ rateUahPerHour: null, paidNow: false })).toBeNull();
    expect(paidNowText({ rateUahPerHour: 45, paidNow: true })).toContain("платний");
    expect(paidNowText({ rateUahPerHour: 45, paidNow: false })).toContain("безкоштовно");
  });
});

describe("siteTitle", () => {
  it("hides the subtitle when the address equals the name", () => {
    expect(siteTitle({ name: "вул. Лисенка", address: "вул. Лисенка" }).subtitle).toBeNull();
    expect(siteTitle({ name: "Паркінг P8", address: "вул. Городоцька" }).subtitle).toBe(
      "вул. Городоцька",
    );
    expect(siteTitle({ name: "x", address: null }).subtitle).toBeNull();
  });
});
