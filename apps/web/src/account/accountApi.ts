import { ApiRequestError } from "../api";
import { apiClient } from "./apiClient";

export interface AuthUser {
  id: number;
  role: "driver" | "inspector" | "admin";
  name: string;
}

export interface Vehicle {
  id: number;
  /** Normalized plate, Latin letters. */
  plate: string;
  role: "OWNER" | "SHARED_DRIVER";
  active: boolean;
}

export interface QuoteInterval {
  from: string;
  to: string;
  paid: boolean;
}

export interface Quote {
  rateUahPerHour: number;
  billingStepMin: number;
  maxStayMin: number | null;
  startedAt: string;
  endsAt: string;
  paidMinutes: number;
  billedMinutes: number;
  feeUah: number;
  intervals: QuoteInterval[];
}

export interface SiteSummary {
  id: number;
  name: string;
  address: string | null;
  zone: string | null;
  zoneName: string | null;
  rateUahPerHour: number | null;
}

export interface ParkingSession {
  id: number;
  vehicleId: number;
  plate: string;
  site: SiteSummary;
  status: "ACTIVE" | "COMPLETED";
  startedAt: string;
  stoppedAt: string | null;
  feeUah: number;
  paid: boolean;
  quote: Quote;
}

export interface Payment {
  id: number;
  targetType: "session" | "fine";
  targetId: number;
  amountUah: number;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  providerRef: string | null;
  failureReason: string | null;
  createdAt: string;
}

/** The signed-in user, or null when nobody is signed in (a 401 is not an error here). */
export async function fetchMe(): Promise<AuthUser | null> {
  try {
    return (await apiClient.json<{ user: AuthUser }>("/me")).user;
  } catch (error) {
    if ((error as { status?: number }).status === 401) return null;
    throw error;
  }
}

export const loginAsDriver = (): Promise<unknown> =>
  apiClient.post("/auth/demo-login", { role: "driver" });

export const logout = (): Promise<unknown> => apiClient.post("/auth/logout");

export const fetchVehicles = async (): Promise<Vehicle[]> =>
  (await apiClient.json<{ vehicles: Vehicle[] }>("/vehicles")).vehicles;

export const addVehicle = async (plate: string): Promise<Vehicle> =>
  (await apiClient.post<{ vehicle: Vehicle }>("/vehicles", { plate })).vehicle;

export const activateVehicle = async (id: number): Promise<Vehicle[]> =>
  (await apiClient.post<{ vehicles: Vehicle[] }>(`/vehicles/${id}/activate`)).vehicles;

export const fetchActiveSessions = async (): Promise<ParkingSession[]> =>
  (await apiClient.json<{ sessions: ParkingSession[] }>("/sessions/active")).sessions;

export const fetchSessionHistory = async (): Promise<ParkingSession[]> =>
  (await apiClient.json<{ sessions: ParkingSession[] }>("/sessions/history")).sessions;

export const startSession = async (siteId: number): Promise<ParkingSession> =>
  (await apiClient.post<{ session: ParkingSession }>("/sessions", { siteId })).session;

export const stopSession = async (id: number): Promise<ParkingSession> =>
  (await apiClient.post<{ session: ParkingSession }>(`/sessions/${id}/stop`)).session;

export const fetchQuote = (siteId: number, durationMin: number) =>
  apiClient.json<{ site: SiteSummary; quote: Quote }>(
    `/sessions/quote?siteId=${siteId}&durationMin=${durationMin}`,
  );

export const fetchPayments = async (): Promise<Payment[]> =>
  (await apiClient.json<{ payments: Payment[] }>("/payments")).payments;

/**
 * Pays a completed session. A 402 (declined card) still carries the failed payment, so it is
 * returned instead of thrown: the screen shows "declined" and offers a retry with a new key.
 */
export async function paySession(
  sessionId: number,
  idempotencyKey: string,
  cardToken?: string,
): Promise<Payment> {
  try {
    return (
      await apiClient.post<{ payment: Payment }>(
        "/payments",
        { targetType: "session", targetId: sessionId, ...(cardToken ? { cardToken } : {}) },
        { "x-idempotency-key": idempotencyKey },
      )
    ).payment;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 402) {
      const payment = (error.body as { payment?: Payment } | null)?.payment;
      if (payment) return payment;
    }
    throw error;
  }
}
