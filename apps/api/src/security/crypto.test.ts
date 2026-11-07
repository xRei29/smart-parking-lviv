import { describe, expect, it } from "vitest";
import { DataProtector } from "./crypto.js";

const KEY = "ab".repeat(32);
const protector = new DataProtector(KEY, "test-server-secret-with-enough-length");

describe("DataProtector", () => {
  it("encrypts and decrypts, including Ukrainian text", () => {
    const text = "Іван Петренко, +380 67 123 45 67";
    const encrypted = protector.encrypt(text);
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(encrypted).not.toContain("Іван");
    expect(protector.decrypt(encrypted)).toBe(text);
  });

  it("gives different ciphertext for the same text (random IV)", () => {
    expect(protector.encrypt("KA1234BM")).not.toBe(protector.encrypt("KA1234BM"));
  });

  it("detects tampering and a wrong key", () => {
    const encrypted = protector.encrypt("secret");
    const raw = Buffer.from(encrypted.slice(3), "base64");
    raw[raw.length - 1] = raw[raw.length - 1]! ^ 1;
    expect(() => protector.decrypt(`v1:${raw.toString("base64")}`)).toThrow();
    const other = new DataProtector("cd".repeat(32), "x".repeat(32));
    expect(() => other.decrypt(encrypted)).toThrow();
    expect(() => protector.decrypt("garbage")).toThrow();
  });

  it("hashes a plate the same way however it is typed", () => {
    const hash = protector.plateHash("КА 1234 ВМ");
    expect(hash).toBe(protector.plateHash("ka1234bm"));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(protector.plateHash("KA1234BN"));
  });

  it("depends on the server secret", () => {
    const other = new DataProtector(KEY, "another-server-secret-with-length-32");
    expect(other.plateHash("KA1234BM")).not.toBe(protector.plateHash("KA1234BM"));
  });

  it("rejects a key of the wrong size", () => {
    expect(() => new DataProtector("abcd", "x".repeat(32))).toThrow(/32 bytes/);
  });
});
