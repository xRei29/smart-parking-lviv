import { describe, expect, it } from "vitest";
import { ApiRequestError } from "../api";
import "../i18n";
import { t } from "../i18n";
import { errorKey } from "./errors";

describe("errorKey", () => {
  it("maps API codes, network failures and rate limits", () => {
    expect(errorKey(new ApiRequestError(409, "no_vehicle", "x"))).toBe("errors.noVehicle");
    expect(errorKey(new ApiRequestError(409, "vehicle_taken", "x"))).toBe("errors.vehicleTaken");
    expect(errorKey(new ApiRequestError(0, "network", "x"))).toBe("errors.network");
    expect(errorKey(new ApiRequestError(429, "bad_request", "x"))).toBe("errors.rateLimit");
  });

  it("falls back to a generic text for unknown errors", () => {
    expect(errorKey(new ApiRequestError(500, "internal_error", "x"))).toBe("errors.generic");
    expect(errorKey(new Error("boom"))).toBe("errors.generic");
  });

  it("every mapped key has a Ukrainian text", () => {
    const codes = [
      "no_vehicle",
      "session_active",
      "site_is_free",
      "vehicle_exists",
      "vehicle_taken",
      "vehicle_limit",
      "invalid_plate",
      "already_paid",
      "payment_in_progress",
      "nothing_to_pay",
      "unauthorized",
      "not_found",
      "invalid_credentials",
      "forbidden",
      "no_violation",
      "fine_exists",
      "overlapping_windows",
      "invalid_request",
    ];
    for (const code of codes) {
      const key = errorKey(new ApiRequestError(400, code, "x"));
      expect(t(key), key).not.toBe(key);
    }
    for (const key of ["errors.network", "errors.rateLimit", "errors.generic"]) {
      expect(t(key), key).not.toBe(key);
    }
  });
});
