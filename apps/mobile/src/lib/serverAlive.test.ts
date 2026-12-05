import { describe, expect, it } from "vitest";
import { serverAlive } from "./serverAlive";

describe("serverAlive", () => {
  it("accepts a healthy server and one whose database is down", () => {
    expect(serverAlive(200)).toBe(true);
    expect(serverAlive(503)).toBe(true);
  });

  it("rejects answers that are not from our server", () => {
    for (const status of [0, 204, 301, 302, 401, 404, 500, 502]) {
      expect(serverAlive(status), String(status)).toBe(false);
    }
  });
});
