import { describe, expect, it } from "vitest";

import { normalizeServerUrl } from "./serverAddress";

describe("normalizeServerUrl", () => {
  it("adds http and the API port to a bare address", () => {
    expect(normalizeServerUrl("192.168.0.5")).toBe("http://192.168.0.5:3000");
    expect(normalizeServerUrl("  my-laptop  ")).toBe("http://my-laptop:3000");
  });

  it("keeps the scheme and the port the user gave, and drops the trailing slash", () => {
    expect(normalizeServerUrl("http://172.20.10.3:4000/")).toBe("http://172.20.10.3:4000");
    expect(normalizeServerUrl("https://parking.example.com")).toBe("https://parking.example.com");
  });

  it("rejects things that are not an address", () => {
    expect(normalizeServerUrl("")).toBeNull();
    expect(normalizeServerUrl("   ")).toBeNull();
    expect(normalizeServerUrl("http://")).toBeNull();
    expect(normalizeServerUrl("not an address")).toBeNull();
    expect(normalizeServerUrl("http://host/api")).toBeNull();
  });
});
