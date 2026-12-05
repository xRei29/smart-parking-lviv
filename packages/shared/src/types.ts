import type { Feature, FeatureCollection, Geometry } from "geojson";

export interface HealthResponse {
  status: "ok" | "degraded";
  db: "up" | "down";
}

/** Properties of one parking site as returned by GET /sites. */
export interface SiteProperties {
  id: number;
  code: string;
  source: "real" | "osm";
  name: string;
  address: string | null;
  kind: string;
  /** Tariff zone code (I..V, T) or null for free parking. */
  zone: string | null;
  zoneName: string | null;
  /** Zone color from the city map; null for free parking. */
  color: string | null;
  rateUahPerHour: number | null;
  scheduleText: string | null;
  paidNow: boolean;
  capacity: number;
  capacityDisabled: number;
  sourceDisabled: "official" | "osm" | "modelled";
  quality: "official" | "tagged" | "estimated";
  evPlaces: number;
  /** 0..1: the typical occupancy of this hour (demo) plus the cars with a running paid session. */
  occupancy: number | null;
  /** Cars with a running paid session here now (the ones the service knows about). */
  liveSessions: number;
}

export type SiteFeature = Feature<Geometry, SiteProperties>;

export interface SitesResponse extends FeatureCollection<Geometry, SiteProperties> {
  meta: {
    count: number;
    total: number;
    truncated: boolean;
    dayType: string;
    hour: number;
    occupancyIsDemo: boolean;
  };
}

export interface Zone {
  code: string;
  name: string;
  shortName: string;
  color: string;
  rateUahPerHour: number;
  sites: number;
  capacity: number;
}

/** A place found by the address search. */
export interface Place {
  label: string;
  lat: number;
  lng: number;
  kind: "street" | "house" | "locality" | "other";
}

export interface GeocodeResponse {
  results: Place[];
  /** The search provider is down: the user can still drop a pin on the map. */
  degraded: boolean;
}

/** One stop of the planner request. */
export interface PlanStopBody {
  label: string;
  lat: number;
  lng: number;
  dwellMin: number;
}

export interface PlanRequestBody {
  stops: PlanStopBody[];
  /** ISO time with an offset. */
  arrivalAt: string;
  preferences: { valuePerMin: number; maxWalkMin: number };
}

export interface PlanGroup {
  /** Indices of the stops served from this parking. */
  stopIdx: number[];
  parking: {
    siteId: number;
    name: string;
    address: string | null;
    zone: string | null;
    zoneName: string | null;
    lat: number;
    lng: number;
    rateUahPerHour: number | null;
  };
  feeUah: number;
  walkMin: number;
  maxWalkMin: number;
  /** 0..1, simulated (demo) */
  occupancy: number;
  stayMin: number;
  costUah: number;
  walkGeometry: { type: "LineString"; coordinates: [number, number][] } | null;
  driveFromPreviousMin: number | null;
  why: PlanReason[];
}

/** Why a parking was chosen: a code and numbers; `reasonText` makes the sentence in the UI language. */
export type PlanReasonCode =
  | "walk_single"
  | "walk_multi"
  | "one_parking_many"
  | "free_site"
  | "tariff_off"
  | "pay"
  | "occupancy_known"
  | "occupancy_unknown"
  | "value"
  | "drive_from_previous"
  | "split_no_path"
  | "split_over_limit"
  | "split_no_common";

export interface PlanReason {
  code: PlanReasonCode;
  params: Record<string, string | number>;
}

export type PlanLabel = "economy" | "balanced" | "closest";

export interface Plan {
  label: PlanLabel;
  totalCostUah: number;
  feeUah: number;
  walkMinTotal: number;
  driveMinTotal: number;
  groups: PlanGroup[];
}

export interface PlanResponse {
  plans: Plan[];
  meta: {
    candidates: number;
    computedMs: number;
    degraded: boolean;
    /** The longest single walk the plans respect, minutes. */
    walkLimitMin: number;
    reason?: "no_candidates" | "no_feasible_parking";
  };
}

/** An error answer of our API ({ code, message, details }) or a network failure (status 0). */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The parsed JSON body of the error answer, if there was one. */
    readonly body: unknown = null,
  ) {
    super(message);
  }
}

// ---- the account of the driver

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

export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
}

export interface SavedCard {
  id: number;
  brand: "visa" | "mastercard" | "other";
  last4: string;
  isDefault: boolean;
}

export interface CardsOverview {
  cards: SavedCard[];
}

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

export type PayTarget = { kind: "session" | "fine" | "order"; id: number };

export type PayCard = { token: string; brand: string; last4: string } | { savedCardId: number };

export type LoginResponse =
  { requires2fa: true; challengeToken: string } | { requires2fa?: undefined; user: AuthUser };
