import { describe, expect, it } from "vitest";
import { parseFontScale } from "./fontSize";

describe("parseFontScale", () => {
  it("accepts the known sizes and falls back to normal for anything else", () => {
    expect(parseFontScale("large")).toBe("large");
    expect(parseFontScale("xlarge")).toBe("xlarge");
    expect(parseFontScale("huge")).toBe("normal");
    expect(parseFontScale(null)).toBe("normal");
  });
});
