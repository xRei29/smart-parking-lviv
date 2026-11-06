import { describe, expect, it } from "vitest";
import { parseCount, parseParkingArea, parseStreetParking } from "./parkingTags.js";

describe("parseCount", () => {
  it("accepts plain integers only", () => {
    expect(parseCount("12")).toBe(12);
    expect(parseCount(" 7 ")).toBe(7);
    expect(parseCount("yes")).toBeNull();
    expect(parseCount("10-20")).toBeNull();
    expect(parseCount(undefined)).toBeNull();
  });
});

describe("parseStreetParking", () => {
  it("returns null without parking tags", () => {
    expect(parseStreetParking({ highway: "residential" })).toBeNull();
  });

  it("reads both sides from parking:both", () => {
    const p = parseStreetParking({
      "parking:both": "lane",
      "parking:both:orientation": "parallel",
    });
    expect(p?.sides).toEqual(["left", "right"]);
    expect(p?.orientation).toBe("parallel");
  });

  it("reads a single side from parking:right", () => {
    expect(parseStreetParking({ "parking:right": "street_side" })?.sides).toEqual(["right"]);
  });

  it("reads parking:lane:* values as orientation", () => {
    const p = parseStreetParking({
      "parking:lane:left": "perpendicular",
      "parking:lane:right": "no",
    });
    expect(p?.sides).toEqual(["left"]);
    expect(p?.orientation).toBe("perpendicular");
  });

  it("lets a side tag override parking:both", () => {
    const p = parseStreetParking({ "parking:both": "lane", "parking:left": "no" });
    expect(p?.sides).toEqual(["right"]);
  });

  it("ignores sides that forbid parking or stopping", () => {
    expect(parseStreetParking({ "parking:both": "no" })).toBeNull();
    expect(
      parseStreetParking({ "parking:both": "lane", "parking:condition:both": "no_stopping" }),
    ).toBeNull();
    expect(parseStreetParking({ "parking:left": "separate" })).toBeNull();
  });

  it("parses fee and per-side capacity, summing only when every side is tagged", () => {
    const tagged = parseStreetParking({
      "parking:both": "lane",
      "parking:both:fee": "yes",
      "parking:both:capacity": "6",
    });
    expect(tagged).toMatchObject({ fee: true, capacity: 12 });

    const partial = parseStreetParking({
      "parking:left": "lane",
      "parking:right": "lane",
      "parking:left:capacity": "6",
    });
    expect(partial?.capacity).toBeNull();
  });
});

describe("parseParkingArea", () => {
  it("returns null for non-parking objects", () => {
    expect(parseParkingArea({ amenity: "bench" })).toBeNull();
  });

  it("defaults to a public surface lot", () => {
    expect(parseParkingArea({ amenity: "parking" })).toMatchObject({
      kind: "lot",
      isPublic: true,
      capacity: null,
    });
  });

  it("maps parking=* to kinds", () => {
    expect(parseParkingArea({ amenity: "parking", parking: "multi-storey" })?.kind).toBe(
      "multi_storey",
    );
    expect(parseParkingArea({ amenity: "parking", parking: "underground" })?.kind).toBe(
      "underground",
    );
    expect(parseParkingArea({ amenity: "parking", parking: "street_side" })?.kind).toBe("street");
  });

  it("marks private, customers-only and garage boxes as not public", () => {
    expect(parseParkingArea({ amenity: "parking", access: "private" })?.isPublic).toBe(false);
    expect(parseParkingArea({ amenity: "parking", access: "customers" })?.isPublic).toBe(false);
    expect(parseParkingArea({ amenity: "parking", parking: "garage_boxes" })?.isPublic).toBe(false);
    expect(parseParkingArea({ amenity: "parking", access: "yes" })?.isPublic).toBe(true);
  });

  it("reads capacity, disabled capacity and fee", () => {
    expect(
      parseParkingArea({
        amenity: "parking",
        capacity: "40",
        "capacity:disabled": "2",
        fee: "yes",
      }),
    ).toMatchObject({ capacity: 40, capacityDisabled: 2, fee: true });
  });
});
