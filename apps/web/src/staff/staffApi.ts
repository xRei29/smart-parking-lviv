import { apiClient } from "../account/apiClient";

// The inspector's types and calls live in the shared package (the Android app uses them too).
import { createInspectorApi } from "@smart-parking/shared";

export type { CheckResult, ExpiredCar, IssuedFine, Verdict } from "@smart-parking/shared";

export const { checkPlate, issueFine, fetchExpiredCars } = createInspectorApi(apiClient);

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

export interface Analytics {
  days: 7 | 30 | 90;
  revenueByDay: { date: string; sessionsUah: number; finesUah: number }[];
  revenueByZone: {
    zone: string;
    zoneName: string;
    color: string;
    sessionsUah: number;
    finesUah: number;
  }[];
  hotspots: { siteId: number; name: string; lat: number; lng: number; fines: number }[];
  totals: { sessionsUah: number; finesUah: number; fines: number };
}

export const fetchAnalytics = (days: 7 | 30 | 90): Promise<Analytics> =>
  apiClient.json<Analytics>(`/admin/analytics?days=${days}`);

export interface AuditEntry {
  id: number;
  actorId: number | null;
  actorRole: string | null;
  action: string;
  target: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
}

export const fetchAudit = async (limit: number): Promise<AuditEntry[]> =>
  (await apiClient.json<{ entries: AuditEntry[] }>(`/admin/audit?limit=${limit}`)).entries;
