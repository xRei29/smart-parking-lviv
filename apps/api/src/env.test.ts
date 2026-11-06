import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

describe("loadEnv", () => {
  it("applies defaults and parses CORS origins", () => {
    const env = loadEnv({ DATABASE_URL: "postgresql://x", CORS_ORIGINS: "http://a, http://b" });
    expect(env.API_PORT).toBe(3000);
    expect(env.CORS_ORIGINS).toEqual(["http://a", "http://b"]);
  });

  it("fails with a clear message when DATABASE_URL is missing", () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });
});
