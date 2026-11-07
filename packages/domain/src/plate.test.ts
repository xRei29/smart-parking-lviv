import { describe, expect, it } from "vitest";
import { isValidPlate, normalizePlate } from "./plate.js";

describe("normalizePlate", () => {
  it("uppercases and removes spaces, dashes and dots", () => {
    expect(normalizePlate("ka 1234-bm")).toBe("KA1234BM");
    expect(normalizePlate(" AA.1234.BB ")).toBe("AA1234BB");
  });

  it("maps Cyrillic look-alikes to Latin", () => {
    expect(normalizePlate("КА1234ВМ")).toBe("KA1234BM");
    expect(normalizePlate("ка 1234 вм")).toBe(normalizePlate("KA1234BM"));
    expect(normalizePlate("АА0001ІН")).toBe("AA0001IH");
  });

  it("is idempotent", () => {
    const once = normalizePlate("Ха 77-77 Ру");
    expect(normalizePlate(once)).toBe(once);
  });
});

describe("isValidPlate", () => {
  it("accepts typical plates and rejects garbage", () => {
    expect(isValidPlate("КА 1234 ВМ")).toBe(true);
    expect(isValidPlate("AB1")).toBe(false);
    expect(isValidPlate("AB 1234 CD 5678 EF")).toBe(false);
    expect(isValidPlate("AB-12$4")).toBe(false);
  });
});
