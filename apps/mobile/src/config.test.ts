import { describe, expect, it } from "vitest";
import { apiBaseUrl } from "./config";

describe("apiBaseUrl", () => {
  it("uses the emulator address by default", () => {
    expect(apiBaseUrl(undefined)).toBe("http://localhost:3000");
    expect(apiBaseUrl("  ")).toBe("http://localhost:3000");
  });
  it("removes trailing slashes", () => {
    expect(apiBaseUrl("http://192.168.0.5:3000//")).toBe("http://192.168.0.5:3000");
  });
});
