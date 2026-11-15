import { createHash, randomBytes } from "node:crypto";
import * as OTPAuth from "otpauth";

// Time-based one-time passwords (RFC 6238) through the checked `otpauth` package: no home-made
// cryptography. The same secret works in Google Authenticator, Authy, 1Password and others.

const ISSUER = "Smart Parking Lviv";
const DIGITS = 6;
const PERIOD_SEC = 30;
/** A code from the previous or the next 30 seconds is accepted too (clock drift). */
const WINDOW = 1;

export function newSecret(): string {
  return new OTPAuth.Secret({ size: 20 }).base32;
}

function totpFor(secret: string, account: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: ISSUER,
    label: account,
    algorithm: "SHA1",
    digits: DIGITS,
    period: PERIOD_SEC,
    secret: OTPAuth.Secret.fromBase32(secret),
  });
}

/** The `otpauth://` link that authenticator apps read from a QR code. */
export const otpauthUrl = (secret: string, account: string): string =>
  totpFor(secret, account).toString();

/** True if `code` is the right code for the secret at `at` (or one step before or after). */
export function verifyTotp(secret: string, code: string, at: Date = new Date()): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  return (
    totpFor(secret, "user").validate({ token: code, timestamp: at.getTime(), window: WINDOW }) !==
    null
  );
}

/** The current code (used by tests). */
export const currentCode = (secret: string, at: Date = new Date()): string =>
  totpFor(secret, "user").generate({ timestamp: at.getTime() });

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alike characters

/** Ten-character recovery codes, like "k3m9x-2pqrt"; each works once. */
export function newRecoveryCodes(count = 8): string[] {
  return Array.from({ length: count }, () => {
    const bytes = randomBytes(10);
    const text = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
    return `${text.slice(0, 5)}-${text.slice(5)}`;
  });
}

/** Recovery codes are compared by hash; spaces and letter case do not matter. */
export const hashRecoveryCode = (code: string): string =>
  createHash("sha256").update(code.trim().toLowerCase().replace(/\s+/g, "")).digest("hex");
