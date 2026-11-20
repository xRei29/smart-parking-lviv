import { describe, expect, it } from "vitest";
import {
  detectBrand,
  expiryValid,
  formatCardNumber,
  formatExpiry,
  luhnValid,
  tokenize,
  validateCard,
} from "./cardProvider";

describe("luhnValid", () => {
  it("accepts the test cards and real-looking numbers", () => {
    expect(luhnValid("4242 4242 4242 4242")).toBe(true);
    expect(luhnValid("5555555555554444")).toBe(true);
    expect(luhnValid("4000 0000 0000 0002")).toBe(true);
  });

  it("rejects a mistyped digit and too short numbers", () => {
    expect(luhnValid("4242 4242 4242 4243")).toBe(false);
    expect(luhnValid("1234")).toBe(false);
    expect(luhnValid("")).toBe(false);
  });
});

describe("detectBrand", () => {
  it("tells Visa and Mastercard apart", () => {
    expect(detectBrand("4242")).toBe("visa");
    expect(detectBrand("5555 5555")).toBe("mastercard");
    expect(detectBrand("2221 0000")).toBe("mastercard");
    expect(detectBrand("3782")).toBe("other");
  });
});

describe("formatting", () => {
  it("groups the number by 4 and cuts it at 19 digits", () => {
    expect(formatCardNumber("4242424242424242")).toBe("4242 4242 4242 4242");
    expect(formatCardNumber("42a42")).toBe("4242");
    expect(formatCardNumber("1".repeat(30)).replace(/ /g, "")).toHaveLength(19);
  });

  it("puts a slash into the expiry date", () => {
    expect(formatExpiry("1")).toBe("1");
    expect(formatExpiry("122")).toBe("12/2");
    expect(formatExpiry("1228")).toBe("12/28");
    expect(formatExpiry("12/28/99")).toBe("12/28");
  });
});

describe("expiryValid", () => {
  const now = new Date("2026-11-15T10:00:00Z");
  it("is valid through the end of the month", () => {
    expect(expiryValid("11/26", now)).toBe(true);
    expect(expiryValid("12/26", now)).toBe(true);
    expect(expiryValid("01/30", now)).toBe(true);
  });
  it("rejects past, impossible and unfinished dates", () => {
    expect(expiryValid("10/26", now)).toBe(false);
    expect(expiryValid("12/25", now)).toBe(false);
    expect(expiryValid("13/30", now)).toBe(false);
    expect(expiryValid("1/3", now)).toBe(false);
  });
});

describe("validateCard", () => {
  const now = new Date("2026-11-15T10:00:00Z");
  it("returns no errors for a good card", () => {
    expect(
      validateCard({ number: "4242 4242 4242 4242", expiry: "12/30", cvv: "123" }, now),
    ).toEqual({});
  });
  it("names every wrong field", () => {
    expect(validateCard({ number: "4242", expiry: "01/20", cvv: "1" }, now)).toEqual({
      number: "card.errors.number",
      expiry: "card.errors.expiry",
      cvv: "card.errors.cvv",
    });
  });
});

describe("tokenize (the stand-in provider)", () => {
  const card = (number: string) => ({ number, expiry: "12/30", cvv: "123" });

  it("never puts the number into the token and keeps only the brand and last 4 digits", async () => {
    const result = await tokenize(card("4242 4242 4242 4242"), 0);
    expect(result).toMatchObject({ brand: "visa", last4: "4242", requiresThreeDs: false });
    expect(result.token).toMatch(/^tok_[0-9a-f]{16}$/);
    expect(JSON.stringify(result)).not.toContain("4242424242424242");
  });

  it("gives a different token each time", async () => {
    const a = await tokenize(card("4242 4242 4242 4242"), 0);
    const b = await tokenize(card("4242 4242 4242 4242"), 0);
    expect(a.token).not.toBe(b.token);
  });

  it("recognises the test cards", async () => {
    expect((await tokenize(card("4000 0000 0000 0002"), 0)).token).toBe("tok_declined");
    expect((await tokenize(card("4000 0000 0000 9995"), 0)).token).toBe("tok_insufficient");
    expect((await tokenize(card("4000 0000 0000 3220"), 0)).requiresThreeDs).toBe(true);
  });
});
