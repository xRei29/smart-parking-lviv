// A stand-in for a card provider (like the card fields of Stripe or LiqPay): it takes what the
// person types, checks it, and gives back a TOKEN. The card number never leaves this module:
// our server only ever gets the token, the brand and the last 4 digits (PLAN rule 7).

export type CardBrand = "visa" | "mastercard" | "other";

export interface CardInput {
  number: string;
  expiry: string;
  cvv: string;
}

export interface CardErrors {
  number?: string;
  expiry?: string;
  cvv?: string;
}

export interface CardToken {
  token: string;
  brand: CardBrand;
  last4: string;
  /** The bank asks to confirm the payment (3-D Secure). */
  requiresThreeDs: boolean;
}

/** The cards of the test mode and what each of them does. Shown under the form. */
export const TEST_CARDS = [
  { number: "4242 4242 4242 4242", key: "success" },
  { number: "4000 0000 0000 3220", key: "threeDs" },
  { number: "4000 0000 0000 0002", key: "declined" },
  { number: "4000 0000 0000 9995", key: "insufficient" },
] as const;

/** The code the stand-in bank accepts in the 3-D Secure step. */
export const THREE_DS_CODE = "123456";

const DECLINED = "4000000000000002";
const INSUFFICIENT = "4000000000009995";
const THREE_DS = "4000000000003220";

export const digitsOnly = (text: string): string => text.replace(/\D/g, "");

/** The Luhn check: catches a mistyped digit. */
export function luhnValid(number: string): boolean {
  const digits = digitsOnly(number);
  if (digits.length < 12) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let value = Number(digits[i]);
    if (double) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
    double = !double;
  }
  return sum % 10 === 0;
}

export function detectBrand(number: string): CardBrand {
  const digits = digitsOnly(number);
  if (/^4/.test(digits)) return "visa";
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(digits)) return "mastercard";
  return "other";
}

/** "4242424242424242" -> "4242 4242 4242 4242" (at most 19 digits). */
export function formatCardNumber(text: string): string {
  return (
    digitsOnly(text)
      .slice(0, 19)
      .match(/.{1,4}/g)
      ?.join(" ") ?? ""
  );
}

/** "1228" -> "12/28". */
export function formatExpiry(text: string): string {
  const digits = digitsOnly(text).slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

/** The card is valid through the last day of its month. */
export function expiryValid(text: string, now: Date): boolean {
  const match = /^(\d{2})\/(\d{2})$/.exec(text);
  if (!match) return false;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return false;
  return year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth() + 1);
}

/** Texts are i18n keys: the screen translates them. */
export function validateCard(card: CardInput, now: Date = new Date()): CardErrors {
  const errors: CardErrors = {};
  if (!luhnValid(card.number)) errors.number = "card.errors.number";
  if (!expiryValid(card.expiry, now)) errors.expiry = "card.errors.expiry";
  if (!/^\d{3,4}$/.test(card.cvv)) errors.cvv = "card.errors.cvv";
  return errors;
}

/** Takes the card and returns a token (after a short pause, like a real request). */
export async function tokenize(card: CardInput, delayMs = 500): Promise<CardToken> {
  const digits = digitsOnly(card.number);
  if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  const last4 = digits.slice(-4);
  const brand = detectBrand(digits);
  if (digits === DECLINED) return { token: "tok_declined", brand, last4, requiresThreeDs: false };
  if (digits === INSUFFICIENT) {
    return { token: "tok_insufficient", brand, last4, requiresThreeDs: false };
  }
  const random = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  return {
    token: `tok_${random}`,
    brand,
    last4,
    requiresThreeDs: digits === THREE_DS,
  };
}
