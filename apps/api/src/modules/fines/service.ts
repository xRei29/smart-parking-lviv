import { fineAmountDue } from "@smart-parking/domain";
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

export interface FinesService {
  list(userId: number): Promise<MyFine[]>;
}

export function createFinesService(deps: {
  repo: FinesRepo;
  protector: DataProtector;
  now?: () => Date;
}): FinesService {
  const now = deps.now ?? (() => new Date());
  return {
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
