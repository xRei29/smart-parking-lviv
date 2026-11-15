import { ApiError } from "../../errors.js";
import type { DataProtector } from "../../security/crypto.js";
import type { AuthRepo } from "./repo.js";
import { hashRecoveryCode, newRecoveryCodes, newSecret, otpauthUrl, verifyTotp } from "./totp.js";

export interface TwoFactorStatus {
  enabled: boolean;
}

export interface TwoFactorSetup {
  /** The key to type into the authenticator app by hand. */
  secret: string;
  /** The link for the QR code. */
  otpauthUrl: string;
}

/** Setting up, switching on and switching off the second step of the staff sign-in. */
export interface TwoFactorService {
  status(userId: number): Promise<TwoFactorStatus>;
  /** A new secret, not active until `enable` gets a code made from it. */
  start(userId: number, account: string): Promise<TwoFactorSetup>;
  /** Checks the first code and switches two-factor on; the recovery codes are shown only now. */
  enable(userId: number, code: string): Promise<{ recoveryCodes: string[] }>;
  /** Switches it off; needs a valid code (or a recovery code). */
  disable(userId: number, code: string): Promise<void>;
}

export function createTwoFactorService(deps: {
  repo: AuthRepo;
  protector: DataProtector;
  now?: () => Date;
}): TwoFactorService {
  const now = deps.now ?? (() => new Date());
  const invalidCode = () => new ApiError(400, "invalid_code", "Невірний код");

  return {
    async status(userId) {
      return { enabled: (await deps.repo.getTwoFactor(userId)).enabled };
    },

    async start(userId, account) {
      const state = await deps.repo.getTwoFactor(userId);
      if (state.enabled) {
        throw new ApiError(409, "two_factor_enabled", "Двоетапний вхід уже увімкнено");
      }
      const secret = newSecret();
      await deps.repo.setTwoFactor(userId, {
        secretEnc: deps.protector.encrypt(secret),
        enabled: false,
      });
      return { secret, otpauthUrl: otpauthUrl(secret, account) };
    },

    async enable(userId, code) {
      const state = await deps.repo.getTwoFactor(userId);
      if (state.enabled) {
        throw new ApiError(409, "two_factor_enabled", "Двоетапний вхід уже увімкнено");
      }
      if (!state.secretEnc)
        throw new ApiError(409, "two_factor_not_started", "Спершу почніть налаштування");
      const secret = deps.protector.decrypt(state.secretEnc);
      if (!verifyTotp(secret, code.replace(/\s+/g, ""), now())) throw invalidCode();
      const recoveryCodes = newRecoveryCodes();
      await deps.repo.replaceRecoveryCodes(userId, recoveryCodes.map(hashRecoveryCode));
      await deps.repo.setTwoFactor(userId, { secretEnc: state.secretEnc, enabled: true });
      return { recoveryCodes };
    },

    async disable(userId, code) {
      const state = await deps.repo.getTwoFactor(userId);
      if (!state.enabled || !state.secretEnc) {
        throw new ApiError(409, "two_factor_not_enabled", "Двоетапний вхід не увімкнено");
      }
      const secret = deps.protector.decrypt(state.secretEnc);
      const ok =
        verifyTotp(secret, code.replace(/\s+/g, ""), now()) ||
        (await deps.repo.consumeRecoveryCode(userId, hashRecoveryCode(code)));
      if (!ok) throw invalidCode();
      await deps.repo.setTwoFactor(userId, { secretEnc: null, enabled: false });
      await deps.repo.replaceRecoveryCodes(userId, []);
    },
  };
}
