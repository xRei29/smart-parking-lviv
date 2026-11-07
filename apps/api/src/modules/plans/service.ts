import {
  feeWithHolidays,
  memoizedFee,
  planSingleParking,
  type Candidate,
  type LatLng,
  type Evaluation,
  type PlanningInput,
  type RouteLine,
  type Stop,
} from "@smart-parking/domain";
import type { FallbackDistanceProvider } from "./distance/fallback.js";
import type { CandidateRow, PlansRepo } from "./repo.js";

/** Candidates are taken from this radius around the stops (PLAN §7.3: 800-1000 m). */
export const CANDIDATE_RADIUS_M = 900;
export const MAX_CANDIDATES = 400;
const TOP_K = 5;

export interface PlanRequest {
  stops: Stop[];
  arrivalAt: Date;
  valuePerMin: number;
  maxWalkMin: number;
}

export interface ParkingInfo {
  siteId: number;
  name: string;
  address: string | null;
  zone: string | null;
  zoneName: string | null;
  lat: number;
  lng: number;
  rateUahPerHour: number | null;
}

export interface GroupPlan {
  stopIdx: number[];
  parking: ParkingInfo;
  feeUah: number;
  walkMin: number;
  /** The longest walk from the parking to a stop of the group. */
  maxWalkMin: number;
  occupancy: number;
  stayMin: number;
  costUah: number;
  walkGeometry: RouteLine | null;
  why: string[];
}

export interface Plan {
  label: "economy" | "balanced" | "closest";
  totalCostUah: number;
  feeUah: number;
  walkMinTotal: number;
  driveMinTotal: number;
  groups: GroupPlan[];
}

export interface PlanResponse {
  plans: Plan[];
  /** Other good single parkings (ranks 2..K), without route geometry. */
  alternatives: GroupPlan[];
  meta: {
    candidates: number;
    computedMs: number;
    degraded: boolean;
    /** Set when `plans` is empty. */
    reason?: "no_candidates" | "no_feasible_parking";
  };
}

export interface PlansService {
  plan(request: PlanRequest): Promise<PlanResponse>;
}

export interface PlansServiceDeps {
  repo: PlansRepo;
  /** A new provider per request: its `degraded` flag describes that request only. */
  createDistance: () => FallbackDistanceProvider;
  now?: () => number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;

function formatDuration(minutes: number): string {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} хв`;
  return m === 0 ? `${h} год` : `${h} год ${m} хв`;
}

function toOptimizerCandidate(row: CandidateRow): Candidate {
  return {
    id: row.id,
    siteId: row.siteId,
    lat: row.lat,
    lng: row.lng,
    tariff: row.tariff,
    occupancy: row.occupancy,
  };
}

/** Short Ukrainian explanations of why this parking was chosen (shown on the result card). */
function explain(
  evaluation: Evaluation,
  row: CandidateRow,
  stops: Stop[],
  valuePerMin: number,
): string[] {
  const why: string[] = [];
  const group = evaluation.group.map((i) => stops[i]!);
  const farthest = Math.round(evaluation.maxWalkToStopMin);
  why.push(
    group.length === 1
      ? `До «${group[0]!.label}» ${farthest} хв пішки; разом із поверненням ${Math.round(evaluation.walkMin)} хв ходьби.`
      : `До найдальшої точки ${farthest} хв пішки; весь маршрут пішки з поверненням ${Math.round(evaluation.walkMin)} хв.`,
  );

  if (!row.tariff) {
    why.push("Безкоштовне паркування, оплата не потрібна.");
  } else if (evaluation.feeUah === 0) {
    why.push(`Тариф ${row.zoneName ?? row.zone} у цей час не діє — платити не потрібно.`);
  } else {
    why.push(
      `Оплата ${evaluation.feeUah} грн за ${formatDuration(evaluation.stayMin)} (${row.tariff.rateUahPerHour} грн/год, ${row.zoneName ?? row.zone}).`,
    );
  }

  const percent = Math.round(evaluation.occupancy * 100);
  why.push(
    row.occupancy
      ? `Завантаженість близько ${percent}% (демо-дані), пошук місця ≈ ${Math.max(1, Math.round(evaluation.searchMin))} хв.`
      : `Завантаженість невідома, прийнято ${percent}%; пошук місця ≈ ${Math.max(1, Math.round(evaluation.searchMin))} хв.`,
  );
  why.push(
    `Ваша хвилина оцінена в ${valuePerMin} грн; загальна вартість варіанту ${round2(evaluation.costUah)} грн.`,
  );
  return why;
}

export function createPlansService(deps: PlansServiceDeps): PlansService {
  const now = deps.now ?? Date.now;

  function groupPlan(
    evaluation: Evaluation,
    rows: CandidateRow[],
    request: PlanRequest,
    geometry: RouteLine | null,
  ): GroupPlan {
    const row = rows[evaluation.candidateIndex]!;
    return {
      stopIdx: evaluation.group,
      parking: {
        siteId: row.siteId,
        name: row.siteName,
        address: row.address,
        zone: row.zone,
        zoneName: row.zoneName,
        lat: row.lat,
        lng: row.lng,
        rateUahPerHour: row.tariff?.rateUahPerHour ?? null,
      },
      feeUah: evaluation.feeUah,
      walkMin: round1(evaluation.walkMin),
      maxWalkMin: round1(evaluation.maxWalkToStopMin),
      occupancy: Math.round(evaluation.occupancy * 1000) / 1000,
      stayMin: Math.round(evaluation.stayMin),
      costUah: round2(evaluation.costUah),
      walkGeometry: geometry,
      why: explain(evaluation, row, request.stops, request.valuePerMin),
    };
  }

  async function compute(request: PlanRequest): Promise<PlanResponse> {
    {
      const started = now();
      const distance = deps.createDistance();
      const finish = (
        plans: Plan[],
        alternatives: GroupPlan[],
        candidates: number,
        reason?: PlanResponse["meta"]["reason"],
      ): PlanResponse => ({
        plans,
        alternatives,
        meta: {
          candidates,
          computedMs: now() - started,
          degraded: distance.degraded,
          ...(reason ? { reason } : {}),
        },
      });

      const rows = await deps.repo.candidatesNear(
        request.stops,
        CANDIDATE_RADIUS_M,
        MAX_CANDIDATES,
      );
      if (rows.length === 0) return finish([], [], 0, "no_candidates");

      const holidays = new Set(await deps.repo.holidays());
      const [walkToStops, walkBetweenStops] = await Promise.all([
        distance.walkMatrix(rows, request.stops),
        distance.walkMatrix(request.stops, request.stops),
      ]);

      const input: PlanningInput = {
        stops: request.stops,
        candidates: rows.map(toOptimizerCandidate),
        walkToStops,
        walkBetweenStops,
        valuePerMin: request.valuePerMin,
        maxWalkMin: request.maxWalkMin,
        holidays,
      };
      const fee = memoizedFee(feeWithHolidays(holidays)).fee;
      const result = planSingleParking(input, request.arrivalAt, TOP_K, fee);
      const best = result.ranked[0];
      if (!best) return finish([], [], rows.length, "no_feasible_parking");

      const bestRow = rows[best.candidateIndex]!;
      const walkPath: LatLng[] = [bestRow, ...best.group.map((i) => request.stops[i]!), bestRow];
      const geometry = await distance.walkRoute(walkPath).catch(() => null);

      const main = groupPlan(best, rows, request, geometry);
      const plan: Plan = {
        label: "balanced",
        totalCostUah: main.costUah,
        feeUah: main.feeUah,
        walkMinTotal: main.walkMin,
        driveMinTotal: 0,
        groups: [main],
      };
      const alternatives = result.ranked.slice(1).map((e) => groupPlan(e, rows, request, null));
      return finish([plan], alternatives, rows.length);
    }
  }

  return {
    async plan(request) {
      const response = await compute(request);
      // The log must never break the answer: a failed insert is ignored.
      deps.repo.saveRequest(request, response, response.meta.computedMs).catch(() => undefined);
      return response;
    },
  };
}
