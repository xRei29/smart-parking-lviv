import type { ApiClient } from "./client";

export type Verdict = "PAID" | "NOT_PAID" | "NOT_REQUIRED";

export interface CheckResult {
  plate: string;
  verdict: Verdict;
  /** False when nobody has registered this plate in the app. */
  vehicleRegistered: boolean;
  site: { id: number; name: string } | null;
  activeSessions: { siteId: number; siteName: string; startedAt: string }[];
  unpaidFines: number;
  /** Fines of this car in the last 12 months, and what a new fine would cost. */
  priorFines: number;
  nextFineUah: number;
  checkedAt: string;
}

export interface IssuedFine {
  id: number;
  plate: string;
  site: { id: number; name: string };
  issuedAt: string;
  dueAt: string;
  amountUah: number;
  status: "ISSUED" | "PAID";
  note: string | null;
}

export interface ExpiredCar {
  sessionId: number;
  plate: string;
  startedAt: string;
  paidUntil: string;
  /** How many minutes ago the paid time ended. */
  overdueMin: number;
  /** A fine was already written for this car here after the paid time ended. */
  fined: boolean;
}

/** The icon and the text key of a verdict: a shape and a word, so it is not told by color alone. */
export function verdictBasics(verdict: Verdict): { icon: string; textKey: string } {
  switch (verdict) {
    case "PAID":
      return { icon: "✓", textKey: "inspector.paid" };
    case "NOT_PAID":
      return { icon: "✕", textKey: "inspector.notPaid" };
    case "NOT_REQUIRED":
      return { icon: "○", textKey: "inspector.notRequired" };
  }
}

/** What an inspector does: check a plate, see the overdue cars of a site, write a fine. */
export function createInspectorApi(client: ApiClient) {
  return {
    checkPlate: (plate: string, siteId: number | null): Promise<CheckResult> =>
      client.json<CheckResult>(
        `/inspector/check?plate=${encodeURIComponent(plate)}${siteId === null ? "" : `&siteId=${siteId}`}`,
      ),

    issueFine: async (input: {
      plate: string;
      siteId: number;
      note?: string;
    }): Promise<IssuedFine> =>
      (await client.post<{ fine: IssuedFine }>("/inspector/fines", input)).fine,

    /** Cars at a site whose paid time has run out (only sessions the service knows about). */
    fetchExpiredCars: (siteId: number): Promise<{ cars: ExpiredCar[] }> =>
      client.json<{ cars: ExpiredCar[] }>(`/inspector/sites/${siteId}/expired`),
  };
}

export type InspectorApi = ReturnType<typeof createInspectorApi>;
