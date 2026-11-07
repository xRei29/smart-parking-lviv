import { apiClient } from "../account/apiClient";

export type Verdict = "PAID" | "NOT_PAID" | "NOT_REQUIRED";

export interface CheckResult {
  plate: string;
  verdict: Verdict;
  /** False when nobody has registered this plate in the app. */
  vehicleRegistered: boolean;
  site: { id: number; name: string } | null;
  activeSessions: { siteId: number; siteName: string; startedAt: string }[];
  unpaidFines: number;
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

export const checkPlate = (plate: string, siteId: number | null): Promise<CheckResult> =>
  apiClient.json<CheckResult>(
    `/inspector/check?plate=${encodeURIComponent(plate)}${siteId === null ? "" : `&siteId=${siteId}`}`,
  );

export const issueFine = async (input: {
  plate: string;
  siteId: number;
  note?: string;
}): Promise<IssuedFine> =>
  (await apiClient.post<{ fine: IssuedFine }>("/inspector/fines", input)).fine;

/** A paid time window: ISO weekdays (1 = Monday ... 7 = Sunday) and local "HH:MM" times. */
export interface PaidWindow {
  days: number[];
  from: string;
  to: string;
}

export interface Tariff {
  id: number;
  code: string;
  name: string;
  rateUahPerHour: number;
  billingStepMin: number;
  paidWindows: PaidWindow[];
  maxStayMin: number | null;
  zones: { code: string; name: string }[];
  sites: number;
}

export interface TariffChange {
  rateUahPerHour: number;
  billingStepMin: number;
  paidWindows: PaidWindow[];
  maxStayMin: number | null;
}

export interface Holiday {
  date: string;
  name: string;
}

export interface Stats {
  generatedAt: string;
  users: { drivers: number; vehicles: number };
  sessions: { active: number; completedLast30Days: number };
  payments: {
    succeeded: number;
    failed: number;
    revenueUah: number;
    revenueLast30DaysUah: number;
  };
  fines: { issued: number; paid: number; unpaid: number };
  planner: { requestsLast24h: number; avgMs: number | null; p95Ms: number | null };
}

export const fetchTariffs = async (): Promise<Tariff[]> =>
  (await apiClient.json<{ tariffs: Tariff[] }>("/admin/tariffs")).tariffs;

export const saveTariff = async (id: number, change: TariffChange): Promise<Tariff> =>
  (
    await apiClient.json<{ tariff: Tariff }>(`/admin/tariffs/${id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(change),
    })
  ).tariff;

export const fetchHolidays = async (year: number): Promise<Holiday[]> =>
  (await apiClient.json<{ holidays: Holiday[] }>(`/admin/holidays?year=${year}`)).holidays;

export const addHoliday = async (holiday: Holiday): Promise<Holiday> =>
  (await apiClient.post<{ holiday: Holiday }>("/admin/holidays", holiday)).holiday;

export const removeHoliday = async (date: string): Promise<void> => {
  await apiClient.request(`/admin/holidays/${date}`, { method: "DELETE" });
};

export const fetchStats = (): Promise<Stats> => apiClient.json<Stats>("/admin/stats");
