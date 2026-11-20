// One idempotency key per payment attempt.
//
// While the answer to a payment is unknown (a network failure, a double tap) the SAME key is
// reused, so the server can recognise a repeat and will not charge twice. After a definite
// answer (paid or declined) the next attempt gets a new key.

export type KeyFactory = () => string;

export class PayAttempts {
  private readonly keys = new Map<string, string>();

  constructor(private readonly newKey: KeyFactory = () => crypto.randomUUID()) {}

  /** The key for this target ("session:5", "fine:5") and card; the same one until `settle` is called. */
  keyFor(target: string | number, cardToken: string | undefined): string {
    const slot = `${target}:${cardToken ?? ""}`;
    let key = this.keys.get(slot);
    if (!key) {
      key = this.newKey();
      this.keys.set(slot, key);
    }
    return key;
  }

  /** The attempt got a definite answer: forget its key. */
  settle(target: string | number, cardToken: string | undefined): void {
    this.keys.delete(`${target}:${cardToken ?? ""}`);
  }
}
