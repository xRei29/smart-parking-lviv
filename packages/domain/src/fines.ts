// Fines (PLAN section 9): a demo amount, a 50% discount for a quick payment, a due date.
// The numbers are DEMO placeholders, not the real city fine.

export interface FineConfig {
  /** Amount of a new fine, UAH. */
  baseAmountUah: number;
  /** Discount for paying within `discountDays` of the issue date, percent. */
  discountPercent: number;
  discountDays: number;
  /** The fine must be paid within this many days. */
  dueDays: number;
}

export const DEFAULT_FINE_CONFIG: FineConfig = {
  baseAmountUah: 400,
  discountPercent: 50,
  discountDays: 10,
  dueDays: 30,
};

const DAY_MS = 24 * 60 * 60 * 1000;

export interface FineAmount {
  /** What must be paid right now. */
  amountUah: number;
  discounted: boolean;
  /** The moment the discount ends. */
  discountUntil: Date;
}

/** The amount to pay at `now` for a fine of `amountUah` issued at `issuedAt`. */
export function fineAmountDue(
  fine: { amountUah: number; issuedAt: Date },
  now: Date,
  config: FineConfig = DEFAULT_FINE_CONFIG,
): FineAmount {
  const discountUntil = new Date(fine.issuedAt.getTime() + config.discountDays * DAY_MS);
  const discounted = now.getTime() <= discountUntil.getTime();
  const factor = discounted ? 1 - config.discountPercent / 100 : 1;
  return {
    amountUah: Math.round(fine.amountUah * factor * 100) / 100,
    discounted,
    discountUntil,
  };
}

export const fineDueAt = (issuedAt: Date, config: FineConfig = DEFAULT_FINE_CONFIG): Date =>
  new Date(issuedAt.getTime() + config.dueDays * DAY_MS);
