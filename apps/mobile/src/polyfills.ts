import * as Crypto from "expo-crypto";

// The shared code calls crypto.randomUUID() (idempotency keys, card tokens); the phone's JS engine
// has no global crypto, so it is provided here.
if (typeof globalThis.crypto?.randomUUID !== "function") {
  Object.defineProperty(globalThis, "crypto", {
    value: { randomUUID: Crypto.randomUUID, getRandomValues: Crypto.getRandomValues },
    configurable: true,
  });
}
