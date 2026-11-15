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
  /** The sum of everything paid for this session. */
  feeUah: number;
  /** The paid time ends at this moment. */
  paidUntil: string;
  /** The paid time has run out, but the session was not stopped yet. */
  expired: boolean;
  /** What was bought: paid and free stretches between the start and `paidUntil`. */
  quote: Quote;
}

/** What a driver buys: priced by the server, paid through the payment window. */
export interface Order {
  id: number;
  status: "PENDING" | "PAID" | "CANCELLED";
  site: { id: number; name: string };
  durationMin: number;
  amountUah: number;
  expiresAt: string;
  sessionId: number | null;
}

export interface Payment {
  id: number;
  targetType: "session" | "fine" | "order";
  targetId: number;
  amountUah: number;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  providerRef: string | null;
  failureReason: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  /** The number of the receipt, for example SP-2026-000042. */
  receiptNo: string;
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

export const createOrder = async (siteId: number, durationMin: number): Promise<Order> =>
  (await apiClient.post<{ order: Order }>("/orders", { siteId, durationMin })).order;

export const extendSession = async (sessionId: number, durationMin: number): Promise<Order> =>
  (await apiClient.post<{ order: Order }>(`/sessions/${sessionId}/extend`, { durationMin })).order;

export const stopSession = async (id: number): Promise<ParkingSession> =>
  (await apiClient.post<{ session: ParkingSession }>(`/sessions/${id}/stop`)).session;

export const fetchQuote = (siteId: number, durationMin: number, startAt?: Date) =>
  apiClient.json<{ site: SiteSummary; quote: Quote }>(
    `/sessions/quote?siteId=${siteId}&durationMin=${durationMin}${
      startAt ? `&startAt=${encodeURIComponent(startAt.toISOString())}` : ""
    }`,
  );

export const fetchPayments = async (): Promise<Payment[]> =>
  (await apiClient.json<{ payments: Payment[] }>("/payments")).payments;

export type PayTarget = { kind: "session" | "fine" | "order"; id: number };

/**
 * Pays a completed session or a fine. A 402 (declined card) still carries the failed payment,
 * so it is returned instead of thrown: the screen shows "declined" and offers a retry.
 */
export type PayCard = { token: string; brand: string; last4: string } | { savedCardId: number };

export async function payTarget(
  target: PayTarget,
  idempotencyKey: string,
  card?: PayCard,
): Promise<Payment> {
  const headers = { "x-idempotency-key": idempotencyKey };
  const cardFields = !card
    ? {}
    : "savedCardId" in card
      ? { savedCardId: card.savedCardId }
      : { cardToken: card.token, cardBrand: card.brand, cardLast4: card.last4 };
  try {
    const answer =
      target.kind !== "fine"
        ? await apiClient.post<{ payment: Payment }>(
            "/payments",
            { targetType: target.kind, targetId: target.id, ...cardFields },
            headers,
          )
        : await apiClient.post<{ payment: Payment }>(
            `/fines/${target.id}/pay`,
            cardFields,
            headers,
          );
    return answer.payment;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 402) {
      const payment = (error.body as { payment?: Payment } | null)?.payment;
      if (payment) return payment;
    }
    throw error;
  }
}

export interface Fine {
  id: number;
  plate: string;
  site: { id: number; name: string };
  issuedAt: string;
  dueAt: string;
  status: "ISSUED" | "PAID";
  note: string | null;
  amountUah: number;
  /** What must be paid now (with the discount while it lasts). */
  amountDueUah: number;
  discounted: boolean;
  discountUntil: string;
}

/** How fines grow with repeated violations (the ladder shown on the fines page). */
export interface Escalation {
  steps: number[];
  priorCount: number;
  nextAmountUah: number;
  resetsAt: string | null;
}

export const fetchMyFines = (): Promise<{ fines: Fine[]; escalation: Escalation }> =>
  apiClient.json<{ fines: Fine[]; escalation: Escalation }>("/fines/my");

/** Sign-in as a demo role; inspector and admin need their password. */
export type LoginResponse =
  { requires2fa: true; challengeToken: string } | { requires2fa?: undefined; user: AuthUser };

export const login = (role: AuthUser["role"], password?: string): Promise<LoginResponse> =>
  apiClient.post<LoginResponse>("/auth/demo-login", { role, ...(password ? { password } : {}) });

/** The second step of the staff sign-in. */
export const verifyTwoFactor = (challengeToken: string, code: string): Promise<unknown> =>
  apiClient.post("/auth/2fa/verify", { challengeToken, code });

export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
}

export const fetchTwoFactor = (): Promise<{ enabled: boolean }> =>
  apiClient.json<{ enabled: boolean }>("/auth/2fa");
export const startTwoFactor = (): Promise<TwoFactorSetup> =>
  apiClient.post<TwoFactorSetup>("/auth/2fa/setup");
export const enableTwoFactor = (code: string): Promise<{ recoveryCodes: string[] }> =>
  apiClient.post<{ recoveryCodes: string[] }>("/auth/2fa/enable", { code });
export const disableTwoFactor = (code: string): Promise<unknown> =>
  apiClient.post("/auth/2fa/disable", { code });

export const loginWithPassword = (login: string, password: string): Promise<unknown> =>
  apiClient.post("/auth/login", { login, password });

export const register = (input: {
  email: string;
  name: string;
  password: string;
}): Promise<unknown> => apiClient.post("/auth/register", input);

export interface SavedCard {
  id: number;
  brand: "visa" | "mastercard" | "other";
  last4: string;
  isDefault: boolean;
}

export interface CardsOverview {
  cards: SavedCard[];
}

export const fetchCards = (): Promise<CardsOverview> => apiClient.json<CardsOverview>("/cards");

export const saveCard = (card: { token: string; brand: string; last4: string }): Promise<unknown> =>
  apiClient.post("/cards", { cardToken: card.token, cardBrand: card.brand, cardLast4: card.last4 });

export const deleteCard = (id: number): Promise<unknown> => apiClient.delete(`/cards/${id}`);

export const makeCardDefault = (id: number): Promise<CardsOverview> =>
  apiClient.post<CardsOverview>(`/cards/${id}/default`);

export interface AppNotification {
  id: number;
  kind: "stay_limit" | "long_stay" | "autopay_paid" | "expiring" | "expired";
  data: Record<string, unknown>;
  createdAt: string;
  read: boolean;
}

export interface NotificationsOverview {
  notifications: AppNotification[];
  unread: number;
}

export const fetchNotifications = (): Promise<NotificationsOverview> =>
  apiClient.json<NotificationsOverview>("/notifications");

export const markNotificationsRead = (): Promise<NotificationsOverview> =>
  apiClient.post<NotificationsOverview>("/notifications/read");
