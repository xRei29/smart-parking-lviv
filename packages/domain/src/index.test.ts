import { describe, expect, it } from "vitest";
import { DOMAIN_PACKAGE } from "./index.js";

describe("domain package", () => {
  it("exports its package name", () => {
    expect(DOMAIN_PACKAGE).toBe("@smart-parking/domain");
  });
});
