import { describe, expect, it } from "vitest";
import { PayAttempts } from "./payAttempt";

function factory() {
  let n = 0;
  return () => `key-${++n}`;
}

describe("PayAttempts", () => {
  it("reuses the key until the attempt is settled (retry after a network failure)", () => {
    const attempts = new PayAttempts(factory());
    const first = attempts.keyFor(1, undefined);
    expect(attempts.keyFor(1, undefined)).toBe(first);
    attempts.settle(1, undefined);
    expect(attempts.keyFor(1, undefined)).not.toBe(first);
  });

  it("uses separate keys for different sessions and different cards", () => {
    const attempts = new PayAttempts(factory());
    const a = attempts.keyFor(1, undefined);
    expect(attempts.keyFor(2, undefined)).not.toBe(a);
    expect(attempts.keyFor(1, "tok_declined")).not.toBe(a);
  });
});
