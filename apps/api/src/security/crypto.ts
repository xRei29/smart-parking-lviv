import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { normalizePlate } from "@smart-parking/domain";

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Protects personal data (PLAN §10): AES-256-GCM for names, phones and plates, and an HMAC for
 * looking a plate up without decrypting every row.
 */
export class DataProtector {
  private readonly key: Buffer;

  constructor(
    keyHex: string,
    private readonly hmacSecret: string,
  ) {
    this.key = Buffer.from(keyHex, "hex");
    if (this.key.length !== 32)
      throw new Error("ENCRYPTION_KEY must be 32 bytes (64 hex characters)");
  }

  /** "v1:" + base64(iv + auth tag + ciphertext). A fresh random IV makes equal texts differ. */
  encrypt(plain: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")}`;
  }

  /** Throws if the data was changed or the key is wrong (GCM authenticates the text). */
  decrypt(payload: string): string {
    const [version, data] = payload.split(":");
    if (version !== VERSION || !data) throw new Error("Unknown encrypted data format");
    const raw = Buffer.from(data, "base64");
    const decipher = createDecipheriv("aes-256-gcm", this.key, raw.subarray(0, IV_BYTES));
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([
      decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString("utf8");
  }

  /** HMAC-SHA256 of the normalized plate, hex. The same plate always gives the same hash. */
  plateHash(plate: string): string {
    return createHmac("sha256", this.hmacSecret).update(normalizePlate(plate)).digest("hex");
  }
}
