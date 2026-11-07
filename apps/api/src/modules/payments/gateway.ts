/** What the gateway needs to take money. `reference` is our payment id: a real gateway dedups by it. */
export interface ChargeRequest {
  amountUah: number;
  reference: string;
  /** Opaque card token from the client (a real gateway never receives card numbers from us). */
  cardToken?: string | undefined;
}

export type ChargeResult =
  { status: "succeeded"; providerRef: string } | { status: "failed"; reason: string };

/**
 * The payment provider behind an interface (PLAN rule 7). Only a fake exists now; LiqPay,
 * Stripe and wallets are deferred (PLAN 2.2).
 */
export interface PaymentGateway {
  charge(request: ChargeRequest): Promise<ChargeResult>;
}

/** Token that the fake gateway declines, to demonstrate a failed payment. */
export const DECLINED_TOKEN = "tok_declined";

/** Simulated gateway: approves everything except the declined test token. */
export class FakePaymentGateway implements PaymentGateway {
  async charge(request: ChargeRequest): Promise<ChargeResult> {
    if (request.cardToken === DECLINED_TOKEN) return { status: "failed", reason: "card_declined" };
    return { status: "succeeded", providerRef: `fake_${request.reference}` };
  }
}
