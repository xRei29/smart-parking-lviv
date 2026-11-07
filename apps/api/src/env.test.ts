import { describe, expect, it } from "vitest";
import { loadEnv } from "./env.js";

const secrets = {
  JWT_SECRET: "j".repeat(32),
  ENCRYPTION_KEY: "ab".repeat(32),
  SERVER_SECRET: "s".repeat(32),
};

describe("loadEnv", () => {
  it("applies defaults and parses CORS origins", () => {
    const env = loadEnv({
      ...secrets,
      DATABASE_URL: "postgresql://x",
      CORS_ORIGINS: "http://a, http://b",
    });
    expect(env.API_PORT).toBe(3000);
    expect(env.CORS_ORIGINS).toEqual(["http://a", "http://b"]);
  });

  it("fails with a clear message when DATABASE_URL is missing", () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it("requires the secrets, with a clear message", () => {
    expect(() => loadEnv({ DATABASE_URL: "postgresql://x" })).toThrow(/JWT_SECRET/);
    expect(() =>
      loadEnv({ ...secrets, DATABASE_URL: "postgresql://x", ENCRYPTION_KEY: "short" }),
    ).toThrow(/ENCRYPTION_KEY/);
  });

  it("refuses placeholder secrets in production only", () => {
    const placeholders = {
      DATABASE_URL: "postgresql://x",
      JWT_SECRET: "change-me-dev-jwt-secret-at-least-32-chars",
      ENCRYPTION_KEY: "0".repeat(64),
      SERVER_SECRET: "change-me-dev-server-secret-at-least-32-chars",
    };
    expect(() => loadEnv({ ...placeholders, NODE_ENV: "production" })).toThrow(/placeholder/);
    expect(() => loadEnv({ ...placeholders, NODE_ENV: "development" })).not.toThrow();
  });

  it("limits POST /plans to 30 requests a minute unless told otherwise", () => {
    const base = { ...secrets, DATABASE_URL: "postgresql://x" };
    expect(loadEnv(base).PLANS_RATE_LIMIT_PER_MIN).toBe(30);
    expect(loadEnv({ ...base, PLANS_RATE_LIMIT_PER_MIN: "100000" }).PLANS_RATE_LIMIT_PER_MIN).toBe(
      100000,
    );
    expect(() => loadEnv({ ...base, PLANS_RATE_LIMIT_PER_MIN: "0" })).toThrow();
  });
});
