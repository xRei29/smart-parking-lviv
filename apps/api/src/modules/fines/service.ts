import {
  DEFAULT_FINE_CONFIG,
  escalationWindowStart,
  fineAmountDue,
  fineBaseAmount,
} from "@smart-parking/domain";
import type { DataProtector } from "../../security/crypto.js";
import type { FinesRepo } from "./repo.js";

export interface MyFine {
  id: number;
  plate: string;
  site: { id: number; name: string };
  issuedAt: string;
  dueAt: string;
  status: "ISSUED" | "PAID";
  note: string | null;
  /** The full amount of the fine. */
  amountUah: number;
  /** What must be paid now (with the discount while it lasts). */
  amountDueUah: number;
  discounted: boolean;
  discountUntil: string;
}

/** The growing-fine ladder for the driver: where the worst of their cars stands now. */
export interface Escalation {
  /** The amounts of the 1st, 2nd, ... fine (the last one is the ceiling). */
  steps: number[];
  /** Fines of the most-fined car in the last 12 months. */
  priorCount: number;
  /** What the next fine would cost. */
  nextAmountUah: number;
  /** When the oldest of those fines stops counting; null without fines. */
  resetsAt: string | null;
}

export interface FinesService {
  list(userId: number): Promise<MyFine[]>;
  escalation(fines: MyFine[]): Escalation;
}

export function createFinesService(deps: {
  repo: FinesRepo;
  protector: DataProtector;
  now?: () => Date;
}): FinesService {
  const now = deps.now ?? (() => new Date());
  return {
    escalation(fines) {
      const since = escalationWindowStart(now()).getTime();
      const byPlate = new Map<string, number[]>();
      for (const fine of fines) {
        const issued = Date.parse(fine.issuedAt);
        if (issued < since) continue;
        byPlate.set(fine.plate, [...(byPlate.get(fine.plate) ?? []), issued]);
      }
      let worst: number[] = [];
      for (const times of byPlate.values()) if (times.length > worst.length) worst = times;
      const oldest = worst.length > 0 ? Math.min(...worst) : null;
      const resets = oldest === null ? null : new Date(oldest);
      if (resets) resets.setUTCMonth(resets.getUTCMonth() + DEFAULT_FINE_CONFIG.escalationMonths);
      return {
        steps: DEFAULT_FINE_CONFIG.escalationUah,
        priorCount: worst.length,
        nextAmountUah: fineBaseAmount(worst.length),
        resetsAt: resets ? resets.toISOString() : null,
      };
    },

    async list(userId) {
      const at = now();
      return (await deps.repo.listForUser(userId)).map((row) => {
        const due = fineAmountDue(row, at);
        return {
          id: row.id,
          plate: deps.protector.decrypt(row.plateEnc),
          site: { id: row.siteId, name: row.siteName },
          issuedAt: row.issuedAt.toISOString(),
          dueAt: row.dueAt.toISOString(),
          status: row.status,
          note: row.note,
          amountUah: row.amountUah,
          amountDueUah: due.amountUah,
          discounted: due.discounted,
          discountUntil: due.discountUntil.toISOString(),
        };
      });
    },
  };
}
