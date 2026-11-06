import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

describe("GET /health", () => {
  it("returns ok when the database is reachable", async () => {
    const app = await buildApp({ corsOrigins: [], checkDb: async () => {} });
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok", db: "up" });
  });

  it("returns 503 when the database is down", async () => {
    const app = await buildApp({
      corsOrigins: [],
      checkDb: async () => {
        throw new Error("connection refused");
      },
    });
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: "degraded", db: "down" });
  });
});
