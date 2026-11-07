import {
  feeWithHolidays,
  memoizedFee,
  choosePlans,
  collectCandidateIndices,
  rankAllGroups,
  VALUE_PRESETS,
  type DriveFn,
  type Candidate,
  type LatLng,
  type Evaluation,
  type PlanningInput,
  type RouteLine,
  type Stop,
} from "@smart-parking/domain";
import type { FallbackDistanceProvider } from "./distance/fallback.js";
import type { CandidateRow, PlansRepo } from "./repo.js";

/**
 * Candidates are taken from this radius around the stops, metres. It follows the walking limit
 * (about 70 m per minute), so every place a driver is willing to walk to is considered:
 * 15 minutes give about 1050 m (PLAN §7.3: 800-1000 m), within 600..1500 m.
 */
export function candidateRadiusM(maxWalkMin: number): number {
  return Math.min(1500, Math.max(600, Math.round(maxWalkMin * 70)));
}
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
  /** Driving minutes from the previous group parking; null for the first group. */
  driveFromPreviousMin: number | null;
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
  meta: {
    candidates: number;
    computedMs: number;
    degraded: boolean;
    /** The longest single walk the plans respect (the driver's limit), minutes. */
    walkLimitMin: number;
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
  walkLimitMin: number,
): string[] {
  const why: string[] = [];
  const group = evaluation.group.map((i) => stops[i]!);
  const farthest = Math.round(evaluation.maxWalkToStopMin);
  why.push(
    group.length === 1
      ? `До «${group[0]!.label}» ${farthest} хв пішки; разом із поверненням ${Math.round(evaluation.walkMin)} хв ходьби.`
      : `До найдальшої точки ${farthest} хв пішки; весь маршрут пішки з поверненням ${Math.round(evaluation.walkMin)} хв.`,
  );

  if (group.length > 1) {
    why.push(
      `Одна парковка для ${group.length} точок: найдовший перехід між точками ${Math.round(evaluation.maxLegMin)} хв пішки (ваш ліміт ${walkLimitMin} хв).`,
    );
  }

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

/**
 * Why a new parking was needed between two groups: either the walk between the neighbouring stops
 * is longer than the driver's limit, or there is no single place within the limit of all stops.
 */
export function splitReason(
  stops: Stop[],
  previousLast: number,
  next: number,
  legMin: number,
  walkLimitMin: number,
): string {
  const from = stops[previousLast]!.label;
  const to = stops[next]!.label;
  if (!Number.isFinite(legMin)) {
    return `Між «${from}» і «${to}» немає пішохідного шляху, тому потрібна ще одна парковка.`;
  }
  if (legMin > walkLimitMin) {
    return `Між «${from}» і «${to}» пішки ≈ ${Math.round(legMin)} хв — більше за ваш ліміт ${walkLimitMin} хв, тому потрібна ще одна парковка.`;
  }
  return `Немає однієї парковки, від якої до всіх цих точок не більше ${walkLimitMin} хв пішки, тому потрібна ще одна парковка.`;
}

export function createPlansService(deps: PlansServiceDeps): PlansService {
  const now = deps.now ?? Date.now;

  function groupPlan(
    evaluation: Evaluation,
    rows: CandidateRow[],
    request: PlanRequest,
    geometry: RouteLine | null,
    driveFromPreviousMin: number | null,
    /** Why this group is not served from the previous parking; null for the first group. */
    splitNote: string | null,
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
      driveFromPreviousMin: driveFromPreviousMin === null ? null : round1(driveFromPreviousMin),
      why: [
        ...(splitNote ? [splitNote] : []),
        ...(driveFromPreviousMin === null
          ? []
          : [
              `Переїзд із попередньої парковки ≈ ${Math.max(1, Math.round(driveFromPreviousMin))} хв авто.`,
            ]),
        ...explain(evaluation, row, request.stops, request.valuePerMin, request.maxWalkMin),
      ],
    };
  }

  async function compute(request: PlanRequest): Promise<PlanResponse> {
    const started = now();
    const distance = deps.createDistance();
    const finish = (
      plans: Plan[],
      candidates: number,
      reason?: PlanResponse["meta"]["reason"],
    ): PlanResponse => ({
      plans,
      meta: {
        candidates,
        computedMs: now() - started,
        degraded: distance.degraded,
        walkLimitMin: request.maxWalkMin,
        ...(reason ? { reason } : {}),
      },
    });

    const rows = await deps.repo.candidatesNear(
      request.stops,
      candidateRadiusM(request.maxWalkMin),
      MAX_CANDIDATES,
    );
    if (rows.length === 0) return finish([], 0, "no_candidates");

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

    // Plans for the three presets of "my minute" and for the user's own value.
    const values = [...new Set([...VALUE_PRESETS, request.valuePerMin])].sort((a, b) => a - b);
    const rankings = values.map((value) =>
      rankAllGroups({ ...input, valuePerMin: value }, request.arrivalAt, TOP_K, fee),
    );

    // Driving times are needed only between the parkings that made it into some ranking.
    const used = collectCandidateIndices(rankings);
    if (used.length === 0) return finish([], rows.length, "no_feasible_parking");
    const position = new Map(used.map((candidate, i) => [candidate, i]));
    const driveMatrix =
      used.length > 1
        ? await distance.driveMatrix(
            used.map((i) => rows[i]!),
            used.map((i) => rows[i]!),
          )
        : [[0]];
    const drive: DriveFn = (from, to) => driveMatrix[position.get(from)!]![position.get(to)!]!;

    const chosen = choosePlans(input, values, rankings, request.arrivalAt, drive, fee);
    if (chosen.length === 0) return finish([], rows.length, "no_feasible_parking");

    const plans = await Promise.all(
      chosen.map(async ({ label, plan }): Promise<Plan> => {
        const groups = await Promise.all(
          plan.groups.map(async (evaluation, index) => {
            const row = rows[evaluation.candidateIndex]!;
            const path: LatLng[] = [row, ...evaluation.group.map((i) => request.stops[i]!), row];
            const geometry = await distance.walkRoute(path).catch(() => null);
            const previous = plan.groups[index - 1];
            const splitNote = previous
              ? splitReason(
                  request.stops,
                  previous.group[previous.group.length - 1]!,
                  evaluation.group[0]!,
                  walkBetweenStops[previous.group[previous.group.length - 1]!]![
                    evaluation.group[0]!
                  ]!,
                  request.maxWalkMin,
                )
              : null;
            return groupPlan(
              evaluation,
              rows,
              request,
              geometry,
              plan.driveMin[index - 1] ?? null,
              splitNote,
            );
          }),
        );
        return {
          label,
          totalCostUah: round2(plan.totalCostUah),
          feeUah: round2(plan.feeUah),
          walkMinTotal: round1(plan.walkMinTotal),
          driveMinTotal: round1(plan.driveMinTotal),
          groups,
        };
      }),
    );
    return finish(plans, rows.length);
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
