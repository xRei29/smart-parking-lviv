import type { ApiClient } from "./client";
import {
  ApiRequestError,
  type AppNotification,
  type AuthUser,
  type CardsOverview,
  type Escalation,
  type Fine,
  type LoginResponse,
  type NotificationsOverview,
  type Order,
  type PayCard,
  type ParkingSession,
  type Payment,
  type PayTarget,
  type Quote,
  type SiteSummary,
  type TwoFactorSetup,
  type Vehicle,
} from "./types";

/** Everything a signed-in driver does, over any client (cookies on the site, tokens in the app). */
export function createAccountApi(client: ApiClient) {
  /** The signed-in user, or null when nobody is signed in (a 401 is not an error here). */
  async function fetchMe(): Promise<AuthUser | null> {
    try {
      return (await client.json<{ user: AuthUser }>("/me")).user;
    } catch (error) {
      if ((error as { status?: number }).status === 401) return null;
      throw error;
    }
  }

  /**
   * Pays an order or a fine. A 402 (declined card) still carries the failed payment, so it is
   * returned instead of thrown: the screen shows "declined" and offers a retry.
   */
  async function payTarget(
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
          ? await client.post<{ payment: Payment }>(
              "/payments",
              { targetType: target.kind, targetId: target.id, ...cardFields },
              headers,
            )
          : await client.post<{ payment: Payment }>(`/fines/${target.id}/pay`, cardFields, headers);
      return answer.payment;
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 402) {
        const payment = (error.body as { payment?: Payment } | null)?.payment;
        if (payment) return payment;
      }
      throw error;
    }
  }

  return {
    fetchMe,
    payTarget,

    logout: (): Promise<unknown> => client.post("/auth/logout"),

    fetchVehicles: async (): Promise<Vehicle[]> =>
      (await client.json<{ vehicles: Vehicle[] }>("/vehicles")).vehicles,
    addVehicle: async (plate: string): Promise<Vehicle> =>
      (await client.post<{ vehicle: Vehicle }>("/vehicles", { plate })).vehicle,
    activateVehicle: async (id: number): Promise<Vehicle[]> =>
      (await client.post<{ vehicles: Vehicle[] }>(`/vehicles/${id}/activate`)).vehicles,

    fetchActiveSessions: async (): Promise<ParkingSession[]> =>
      (await client.json<{ sessions: ParkingSession[] }>("/sessions/active")).sessions,
    fetchSessionHistory: async (): Promise<ParkingSession[]> =>
      (await client.json<{ sessions: ParkingSession[] }>("/sessions/history")).sessions,
    createOrder: async (siteId: number, durationMin: number): Promise<Order> =>
      (await client.post<{ order: Order }>("/orders", { siteId, durationMin })).order,
    extendSession: async (sessionId: number, durationMin: number): Promise<Order> =>
      (await client.post<{ order: Order }>(`/sessions/${sessionId}/extend`, { durationMin })).order,
    stopSession: async (id: number): Promise<ParkingSession> =>
      (await client.post<{ session: ParkingSession }>(`/sessions/${id}/stop`)).session,
    fetchQuote: (siteId: number, durationMin: number, startAt?: Date) =>
      client.json<{ site: SiteSummary; quote: Quote }>(
        `/sessions/quote?siteId=${siteId}&durationMin=${durationMin}${
          startAt ? `&startAt=${encodeURIComponent(startAt.toISOString())}` : ""
        }`,
      ),

    fetchPayments: async (): Promise<Payment[]> =>
      (await client.json<{ payments: Payment[] }>("/payments")).payments,

    fetchMyFines: (): Promise<{ fines: Fine[]; escalation: Escalation }> =>
      client.json<{ fines: Fine[]; escalation: Escalation }>("/fines/my"),

    /** Sign-in as a demo role; inspector and admin need their password. */
    login: (role: AuthUser["role"], password?: string): Promise<LoginResponse> =>
      client.post<LoginResponse>("/auth/demo-login", { role, ...(password ? { password } : {}) }),
    /** The second step of the staff sign-in. */
    verifyTwoFactor: (challengeToken: string, code: string): Promise<unknown> =>
      client.post("/auth/2fa/verify", { challengeToken, code }),
    loginWithPassword: (login: string, password: string): Promise<LoginResponse> =>
      client.post<LoginResponse>("/auth/login", { login, password }),
    register: (input: { email: string; name: string; password: string }): Promise<unknown> =>
      client.post("/auth/register", input),

    fetchTwoFactor: (): Promise<{ enabled: boolean }> =>
      client.json<{ enabled: boolean }>("/auth/2fa"),
    startTwoFactor: (): Promise<TwoFactorSetup> => client.post<TwoFactorSetup>("/auth/2fa/setup"),
    enableTwoFactor: (code: string): Promise<{ recoveryCodes: string[] }> =>
      client.post<{ recoveryCodes: string[] }>("/auth/2fa/enable", { code }),
    disableTwoFactor: (code: string): Promise<unknown> =>
      client.post("/auth/2fa/disable", { code }),

    fetchCards: (): Promise<CardsOverview> => client.json<CardsOverview>("/cards"),
    saveCard: (card: { token: string; brand: string; last4: string }): Promise<unknown> =>
      client.post("/cards", {
        cardToken: card.token,
        cardBrand: card.brand,
        cardLast4: card.last4,
      }),
    deleteCard: (id: number): Promise<unknown> => client.delete(`/cards/${id}`),
    makeCardDefault: (id: number): Promise<CardsOverview> =>
      client.post<CardsOverview>(`/cards/${id}/default`),

    fetchNotifications: (): Promise<NotificationsOverview> =>
      client.json<NotificationsOverview>("/notifications"),
    markNotificationsRead: (): Promise<NotificationsOverview> =>
      client.post<NotificationsOverview>("/notifications/read"),
  };
}

export type AccountApi = ReturnType<typeof createAccountApi>;
export type { AppNotification };
